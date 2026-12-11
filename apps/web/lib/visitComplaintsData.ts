import { prisma, parseStateTags, STATE_TAGS, WELLBEING_TAG_IDS } from "@tishacare/db";
import { parseEmotions } from "@/lib/thoughts";
import { fmtMood, fmtNum } from "@/lib/visit";
import { parseComplaints, type ComplaintBase } from "@/lib/visitComplaints";
import { readTopics } from "@/lib/visitTopics";

// Server side of the "Жалобы" section: the patient's own words since the last
// appointment, how often each state tag came up, and per complaint wording a
// line of what the data shows ("тэг «Тревожно» в 18 отметках из 52").

const DAY = 24 * 60 * 60 * 1000;
const DEFAULT_PERIOD_DAYS = 30;
const MAX_RECORDS = 12;

function avg(nums: number[]): number | null {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

/** "HH:MM" -> minutes after midnight, null when malformed */
function minutes(t: string | null): number | null {
  const m = t ? /^(\d{1,2}):(\d{2})$/.exec(t) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

const hhmm = (min: number) => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")}`;

function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return one;
  return d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? few : many;
}
/** prepositional "в 1 отметке" / "в 5 отметках" */
const inN = (n: number, one: string, many: string) => `в ${n} ${n % 10 === 1 && n % 100 !== 11 ? one : many}`;
const nights = (n: number) => `${n} ${plural(n, "ночь", "ночи", "ночей")}`;

/**
 * What the patient asked to discuss: on the visit's own row when it was
 * started from the planned appointment, otherwise on a planned appointment of
 * theirs answered in the last week (the doctor started a fresh visit).
 */
async function loadWants(patientId: string, encounterId: string): Promise<ComplaintBase["wants"]> {
  const enc =
    (await prisma.encounter.findFirst({
      where: { id: encounterId, patientTopicsAt: { not: null } },
      select: { patientTopics: true, patientTopicsAt: true },
    })) ??
    (await prisma.encounter.findFirst({
      where: { patientId, status: "planned", patientTopicsAt: { gte: new Date(Date.now() - 7 * DAY) } },
      orderBy: { date: "asc" },
      select: { patientTopics: true, patientTopicsAt: true },
    }));
  const t = enc ? readTopics(enc.patientTopics) : null;
  return t && enc?.patientTopicsAt ? { ...t, at: enc.patientTopicsAt.toISOString() } : null;
}

export async function loadComplaintBase(patientId: string, encounterId: string, before: Date): Promise<ComplaintBase> {
  const last = await prisma.encounter.findFirst({
    where: { patientId, status: "done", date: { lt: before } },
    orderBy: { date: "desc" },
    select: { date: true, workspace: true },
  });
  const from = last ? last.date : new Date(before.getTime() - DEFAULT_PERIOD_DAYS * DAY);
  const prevFrom = new Date(from.getTime() - Math.max(DAY, before.getTime() - from.getTime()));

  const [checkIns, thoughts, sleep, wants] = await Promise.all([
    prisma.checkIn.findMany({
      where: { patientId, date: { gte: prevFrom, lte: before } },
      orderBy: { date: "desc" },
      select: { id: true, date: true, mood: true, stateTags: true, note: true, energyLevel: true },
    }),
    prisma.thought.findMany({
      where: { patientId, createdAt: { gte: from, lte: before } },
      orderBy: { createdAt: "desc" },
      select: { id: true, createdAt: true, content: true, emotions: true, intensity: true },
    }),
    prisma.sleepEntry.findMany({
      where: { patientId, date: { gte: prevFrom, lte: before } },
      orderBy: { date: "desc" },
      select: { id: true, date: true, hours: true, wakeTime: true, quality: true, note: true },
    }),
    loadWants(patientId, encounterId),
  ]);
  const now = checkIns.filter((c) => c.date >= from);
  const prevCheckIns = checkIns.filter((c) => c.date < from);
  const sleepNow = sleep.filter((s) => s.date >= from);
  const sleepPrev = sleep.filter((s) => s.date < from);

  const records: ComplaintBase["records"] = [
    ...now.filter((c) => c.note?.trim()).map((c) => ({ id: `c${c.id}`, date: c.date.toISOString(), kind: "отметка", text: c.note!.trim(), intensity: null })),
    ...thoughts.map((t) => ({ id: `t${t.id}`, date: t.createdAt.toISOString(), kind: "мысль", text: t.content.trim(), intensity: t.intensity })),
    ...sleepNow.filter((s) => s.note?.trim()).map((s) => ({ id: `s${s.id}`, date: s.date.toISOString(), kind: "сон", text: s.note!.trim(), intensity: null })),
  ]
    .filter((r) => r.text)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, MAX_RECORDS)
    .map((r) => ({ ...r, text: r.text.length > 240 ? `${r.text.slice(0, 239)}…` : r.text }));

  const tagCount = new Map<string, number>();
  for (const c of now) for (const t of parseStateTags(c.stateTags)) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
  const tagFreq = STATE_TAGS.filter((t) => !WELLBEING_TAG_IDS.includes(t.id) && tagCount.get(t.id))
    .map((t) => ({ label: t.label.toLowerCase(), n: tagCount.get(t.id)! }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 6);

  const evidence: Record<string, string> = {};
  const total = now.length;
  const tagLine = (id: string, label: string) => {
    const n = tagCount.get(id) ?? 0;
    return n ? `тег «${label}» ${inN(n, "отметке", "отметках")} из ${total}` : "";
  };
  const join = (...parts: string[]) => parts.filter(Boolean).join(", ");

  const fearThoughts = thoughts.filter((t) => parseEmotions(t.emotions).some((e) => e === "anxiety" || e === "fear")).length;
  evidence["Тревога"] = join(tagLine("anxious", "Тревожно"), tagLine("tense", "Напряжённо"), fearThoughts ? `тревога или страх ${inN(fearThoughts, "записи", "записях")} дневника мыслей` : "");
  evidence["Раздражительность"] = join(
    tagLine("irritable", "Раздражённо"),
    tagLine("restless", "На взводе"),
  );
  const moods = now.map((c) => c.mood);
  evidence["Колебания настроения"] = join(
    tagLine("mixed", "«Качает»"),
    tagLine("activated", "Разогнан(а)"),
    tagLine("racing", "Мысли скачут"),
    tagLine("agitated", "Не сидится"),
    tagLine("grandiose", "Всё по плечу"),
    moods.length >= 3 && Math.max(...moods) - Math.min(...moods) >= 3
      ? `настроение от ${fmtMood(Math.min(...moods))} до ${fmtMood(Math.max(...moods))}`.replace(/,0/g, "")
      : "",
  );
  const moodNow = avg(moods);
  const moodPrev = avg(prevCheckIns.map((c) => c.mood));
  evidence["Сниженное настроение"] = join(
    moodNow !== null ? `настроение в среднем ${fmtMood(moodNow)}${moodPrev !== null ? `, было ${fmtMood(moodPrev)}` : ""}` : "",
    tagLine("empty", "Пусто"),
    tagLine("gloomy", "Тоскливо"),
    tagLine("sad", "Грустно"),
    tagLine("hopeless", "Безнадёжно"),
    tagLine("guilt", "Виню себя"),
    tagLine("apathetic", "Апатично"),
  );
  const energies = now.map((c) => c.energyLevel).filter((v): v is number => v != null);
  const lowEnergy = energies.filter((v) => v <= 2).length;
  evidence["Усталость"] = join(
    lowEnergy ? `энергия 1 или 2 из 5 ${inN(lowEnergy, "отметке", "отметках")} из ${energies.length}` : "",
    tagLine("slowed", "Заторможенно"),
  );
  evidence["Снижение концентрации"] = join(tagLine("foggy", "Туман в голове"), tagLine("distracted", "Рассеянно"));

  const sleepAvg = avg(sleepNow.map((s) => s.hours));
  const sleepPrevAvg = avg(sleepPrev.map((s) => s.hours));
  const poor = sleepNow.filter((s) => s.quality != null && s.quality <= 2).length;
  const sleepLine = sleepAvg !== null
    ? join(
        `дневник сна: в среднем ${fmtNum(sleepAvg)} ч за ${nights(sleepNow.length)}${sleepPrevAvg !== null ? `, было ${fmtNum(sleepPrevAvg)}` : ""}`,
        poor ? `плохое качество ${poor} ${plural(poor, "раз", "раза", "раз")}` : "",
      )
    : "";
  const wakes = sleepNow.map((s) => minutes(s.wakeTime)).filter((m): m is number => m !== null);
  const early = wakes.filter((m) => m < 5 * 60).length;
  evidence["Трудности засыпания"] = sleepLine;
  evidence["Ранние пробуждения"] = join(
    sleepLine,
    early ? `подъём раньше 5:00: ${early} из ${nights(wakes.length)}, в среднем в ${hhmm(avg(wakes)!)}` : "",
  );
  for (const k of Object.keys(evidence)) if (!evidence[k]) delete evidence[k];

  const prevItems = last ? parseComplaints((last.workspace as { complaints?: unknown } | null)?.complaints).items : [];
  return {
    from: from.toISOString(),
    sinceLastVisit: !!last,
    prev: last && prevItems.length ? { date: last.date.toISOString(), items: prevItems.map((i) => i.text) } : null,
    records,
    tagFreq,
    evidence,
    wants,
  };
}
