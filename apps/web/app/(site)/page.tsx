import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import styles from "./page.module.css";
import DemoTabs from "@/components/landing/DemoTabs";
import NavLinks from "@/components/landing/NavLinks";

export const metadata: Metadata = {
  title: "TishaCare: комплаенс и приверженность лечению между приёмами",
  description:
    "Платформа ведения пациентов с БАР: напоминания о препаратах, ежедневная отметка в Telegram, мягкая игровая мотивация и режим приёма, который сам собирает протокол для врача.",
};

const BOT_URL = "https://t.me/tishacarebot";

// Same «t» as app/icon.svg (the favicon), drawn over the gradient square.
function BrandMark() {
  return (
    <span className={styles.brandDot} aria-hidden="true">
      <svg viewBox="0 0 32 32" width="100%" height="100%">
        <g fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14.5 7.5V19.5Q14.5 24.5 19.5 24.5H21" />
          <path d="M10 12.5H20.5" />
        </g>
      </svg>
    </span>
  );
}

const USP = [
  {
    icon: "💊",
    tone: "",
    title: "Приверженность видна в цифрах",
    text: "Бот напоминает о каждом приёме препарата, пациент отмечает «принял» в одно касание. Врач видит приверженность за период, а не верит на слово.",
  },
  {
    icon: "🗓️",
    tone: "mint",
    title: "Депо и титрация под контролем",
    text: "Покрытие депо-препаратов с окном допуска и расписание титрации по дням. Пациент знает, сколько принимать сегодня, врач видит, когда пора следующая инъекция.",
  },
  {
    icon: "🦫",
    tone: "sand",
    title: "Игровая мотивация без давления",
    text: "Плотина Тиши растёт за регулярность записей. Плохой день засчитывается так же, как хороший: награждаем привычку, а не «правильные» ответы.",
  },
  {
    icon: "🚦",
    tone: "",
    title: "Триаж, который говорит почему",
    text: "Пропуски препаратов, падение настроения за неделю, молчание, мысли о самоповреждении в PHQ-9, сыпь на ламотриджине: такие пациенты сами поднимаются наверх списка.",
  },
  {
    icon: "📝",
    tone: "mint",
    title: "Протокол собирается сам",
    text: "Режим приёма: жалобы предложены из записей пациента, шкалы и решения по терапии в одном окне, абзацы протокола складываются из нажатых формулировок.",
  },
  {
    icon: "📨",
    tone: "sand",
    title: "Лечение не заканчивается у двери",
    text: "После приёма план пунктами уходит пациенту в Telegram, изменения терапии приходят сообщением, накануне следующего визита бот сам напомнит.",
  },
  {
    icon: "🩺",
    tone: "",
    title: "Клинический язык",
    text: "Диагноз по МКБ-10 до 5-го знака, YMRS врача, CGI-S, PHQ-9, MDQ по клиническим критериям, сравнение самооценки пациента с оценкой на приёме.",
  },
  {
    icon: "📱",
    tone: "mint",
    title: "Ничего не нужно устанавливать",
    text: "Пациент работает в Telegram Mini App или добавляет иконку на экран телефона. Выгрузка карты в CSV и на печать для вашей МИС.",
  },
];

export default function LandingPage() {
  return (
    <div className={styles.page}>
      {/* ---------- nav ---------- */}
      <header className={styles.nav}>
        <div className={`${styles.wrap} ${styles.navInner}`}>
          <Link href="/" className={styles.brand}>
            <BrandMark />
            TishaCare
          </Link>
          <NavLinks />
          <div className={styles.navSpacer} />
          <div className={styles.navActions}>
            <Link href="/login" className={`${styles.btnGhost} ${styles.btnSm}`}>
              Войти
            </Link>
            <Link href="/register" className={`${styles.btnPrimary} ${styles.btnSm}`}>
              Подключить клинику
            </Link>
          </div>
        </div>
      </header>

      {/* ---------- hero ---------- */}
      <section className={styles.hero}>
        <div className={`${styles.wrap} ${styles.heroGrid}`}>
          <div>
            <span className={styles.heroKicker}>Комплаенс между приёмами</span>
            <h1 className={styles.h1}>
              Пациент держится за лечение каждый день, а не только в кабинете
            </h1>
            <p className={styles.heroSub}>
              TishaCare ведёт лечение через платформу: напоминания о препаратах,
              30-секундная отметка в Telegram, мягкая игровая мотивация для
              пациента и режим приёма, который сам собирает протокол для врача.
            </p>
            <div className={styles.heroCtas}>
              <Link href="/register" className={styles.btnPrimary}>
                Подключить клинику
              </Link>
              <a href={BOT_URL} className={styles.btnGhost} target="_blank" rel="noreferrer">
                Открыть Mini App пациента
              </a>
            </div>
            <div className={styles.heroStats}>
              <div>
                <b>30 сек</b>
                <span>в день на отметку состояния и препаратов</span>
              </div>
              <div>
                <b>10+</b>
                <span>шкал и опросников, включая YMRS и CGI-S</span>
              </div>
              <div>
                <b>0</b>
                <span>приложений для установки: всё в Telegram</span>
              </div>
            </div>
          </div>

          <div className={styles.mock} aria-hidden="true">
            <div className={styles.mockBar}>
              <span className={styles.mockDots}>
                <i />
                <i />
                <i />
              </span>
              Дашборд врача · Требуют внимания
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={styles.mockShot} src="/landing/triage.png" alt="" />
            <div className={styles.mockBar}>
              <span className={styles.mockDots}>
                <i />
                <i />
                <i />
              </span>
              Карта пациента · Самочувствие
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={styles.mockShot} src="/landing/dynamics.png" alt="" />
          </div>
        </div>
      </section>

      {/* ---------- USP ---------- */}
      <section className={styles.section}>
        <div className={styles.wrap}>
          <span className={styles.kicker}>Почему TishaCare</span>
          <h2 className={styles.h2}>Восемь причин, почему пациенты остаются в лечении</h2>
          <p className={styles.lead}>
            Мы соединили то, что обычно живёт в разных местах: напоминания,
            самонаблюдение, мотивацию, триаж и документацию приёма.
          </p>
          <div className={styles.grid4}>
            {USP.map((u) => (
              <div key={u.title} className={styles.card}>
                <div
                  className={`${styles.cardIcon} ${
                    u.tone === "mint" ? styles.cardIconMint : u.tone === "sand" ? styles.cardIconSand : ""
                  }`}
                >
                  {u.icon}
                </div>
                <h3>{u.title}</h3>
                <p>{u.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- problem ---------- */}
      <section className={`${styles.section} ${styles.sectionSoft}`}>
        <div className={styles.wrap}>
          <span className={styles.kicker}>Проблема</span>
          <h2 className={styles.h2}>Лечение срывается не на приёме, а между приёмами</h2>
          <p className={styles.lead}>
            Пациент с БАР приходит раз в несколько недель и пересказывает по
            памяти. Пропущенные таблетки, сбитый сон и первые признаки фазы врач
            узнаёт, когда они уже развернулись.
          </p>
          <div className={styles.problemGrid}>
            <div className={styles.problemItem}>
              <strong>~50%</strong>
              <span>
                пациентов с хроническими заболеваниями не соблюдают назначения
                полностью (оценка ВОЗ)
              </span>
            </div>
            <div className={styles.problemItem}>
              <strong>по памяти</strong>
              <span>пациент вспоминает последние дни, а не три недели между визитами</span>
            </div>
            <div className={styles.problemItem}>
              <strong>поздно</strong>
              <span>отмену препарата или срыв режима замечают уже на приёме</span>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- compliance loop ---------- */}
      <section id="compliance" className={styles.section}>
        <div className={styles.wrap}>
          <span className={styles.kicker}>Комплаенс</span>
          <h2 className={styles.h2}>Ежедневная петля, которая удерживает пациента в лечении</h2>
          <p className={styles.lead}>
            Приверженность не появляется от одной беседы. Она строится из
            маленьких повторяющихся действий, и платформа берёт их на себя.
          </p>
          <div className={styles.loop}>
            <div className={styles.loopStep}>
              <div className={styles.stepNum}>1</div>
              <h3>Напомнить</h3>
              <p>
                Бот напоминает о каждом приёме препарата в назначенное время, об
                отметке состояния и о визите накануне.
              </p>
            </div>
            <div className={styles.loopStep}>
              <div className={styles.stepNum}>2</div>
              <h3>Отметить</h3>
              <p>
                Пациент в одно касание отмечает «принял» или «пропустил»,
                настроение, сон и энергию. Переносимость и побочные эффекты тоже.
              </p>
            </div>
            <div className={styles.loopStep}>
              <div className={styles.stepNum}>3</div>
              <h3>Увидеть</h3>
              <p>
                Врач видит приверженность за период, покрытие депо, график
                самочувствия и флаги триажа с причиной.
              </p>
            </div>
            <div className={styles.loopStep}>
              <div className={styles.stepNum}>4</div>
              <h3>Поддержать</h3>
              <p>
                Сообщение от врача, план после приёма и мягкий зов обратно после
                паузы, без упрёков. Пациент может отключить напоминания.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- motivation / gamification ---------- */}
      <section id="motivation" className={`${styles.section} ${styles.sectionSoft}`}>
        <div className={`${styles.wrap} ${styles.split}`}>
          <div className={styles.damCard}>
            <Image
              src="/gamification/stage-4.png"
              alt="Плотина Тиши: этап «Тихий пруд»"
              width={520}
              height={520}
              className={styles.damImg}
            />
            <div className={styles.damStages}>
              <span>Первая веточка</span>
              <span>Запруда</span>
              <span>Крепкая плотина</span>
              <span className={styles.damStageOn}>Тихий пруд</span>
              <span>Домик</span>
              <span>Смена сезонов</span>
            </div>
          </div>

          <div>
            <span className={styles.kicker}>Геймификация</span>
            <h2 className={styles.h2}>Тиша строит плотину вместе с пациентом</h2>
            <p className={styles.lead}>
              Каждая запись добавляет веточку. За месяцы наблюдения плотина
              превращается в тихий пруд и домик. Так регулярность становится
              видимой и приятной, а не обязанностью.
            </p>
            <ul className={styles.featureList}>
              <li>
                <span className={styles.featureBullet}>✓</span>
                <span>
                  <b>Награда за привычку, не за содержание</b>
                  Тяжёлый день или пропущенная таблетка засчитываются так же, как
                  хороший день. Пациенту незачем приукрашивать.
                </span>
              </li>
              <li>
                <span className={styles.featureBullet}>✓</span>
                <span>
                  <b>Пауза замораживает, а не отнимает</b>
                  Никаких стриков, штрафов, очков и рейтингов. Прогресс только
                  растёт, возвращаться не стыдно.
                </span>
              </li>
              <li>
                <span className={styles.featureBullet}>✓</span>
                <span>
                  <b>Защита от «гипоманиакального рывка»</b>
                  Этапы зависят и от числа записей, и от календаря: всплеск
                  активности за пару дней не перескочит этапы.
                </span>
              </li>
              <li>
                <span className={styles.featureBullet}>✓</span>
                <span>
                  <b>Открытия со временем</b>
                  «Ритм недели», «Связи», «Год назад», «Сезоны у плотины»: новые
                  взгляды на свои данные открываются по мере наблюдения.
                </span>
              </li>
              <li>
                <span className={styles.featureBullet}>✓</span>
                <span>
                  <b>Врачу видна регулярность</b>
                  В карте пациента строка вида «ведёт записи 4 мес., регулярность
                  за 30 дней: 26/30».
                </span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* ---------- treatment via platform ---------- */}
      <section id="treatment" className={styles.section}>
        <div className={styles.wrap}>
          <span className={styles.kicker}>Лечение через платформу</span>
          <h2 className={styles.h2}>Весь цикл приёма в одном месте: до, во время и после</h2>
          <p className={styles.lead}>
            Врач ведёт пациента на платформе, а не в разрозненных заметках.
            Режим приёма проводит по разделам и помогает составить протокол из
            того, что уже известно о пациенте.
          </p>

          <div className={styles.phases}>
            <div className={styles.phase}>
              <span className={styles.phaseTag}>До приёма</span>
              <h3>Врач приходит подготовленным</h3>
              <ul className={styles.checkList}>
                <li>Накануне пациенту приходит напоминание и вопрос «что обсудить на приёме»</li>
                <li>Темы пациента видны врачу первыми, над жалобами</li>
                <li>PHQ-9 можно заранее отправить пациенту в бот</li>
                <li>Сводка за 30 дней: настроение по неделям, сон, приём препаратов</li>
              </ul>
            </div>
            <div className={`${styles.phase} ${styles.phaseMain}`}>
              <span className={styles.phaseTag}>На приёме</span>
              <h3>Режим приёма ведёт по разделам</h3>
              <ul className={styles.checkList}>
                <li>Заметки по ходу беседы: «коротко, разложим потом»</li>
                <li>Жалобы предложены из записей пациента, с готовыми формулировками</li>
                <li>YMRS врача, CGI-S, PHQ-9 и сравнение самооценки с клинической</li>
                <li>Решения по терапии с причинами, диагноз по МКБ-10</li>
                <li>Каждый флаг триажа нужно отметить, прежде чем завершить</li>
              </ul>
            </div>
            <div className={styles.phase}>
              <span className={styles.phaseTag}>После приёма</span>
              <h3>План уходит пациенту</h3>
              <ul className={styles.checkList}>
                <li>План пунктами приходит пациенту в Telegram</li>
                <li>Об изменениях терапии бот сообщит сам</li>
                <li>Следующий приём создаётся автоматически, с напоминанием накануне</li>
                <li>На следующем визите врач отмечает, что из плана сделано</li>
              </ul>
            </div>
          </div>

          <div className={styles.protocol}>
            <div className={styles.protocolText}>
              <span className={styles.kicker}>Протокол приёма</span>
              <h3>Абзацы складываются из нажатых формулировок</h3>
              <p>
                Врач не печатает протокол с нуля. Он нажимает на подходящие
                формулировки жалоб, раскладывает заметки по разделам и получает
                готовый текст. Ресурсы, цели и диагноз сохраняются в карточке
                пациента с датой.
              </p>
            </div>
            <div className={styles.protocolMock} aria-hidden="true">
              <div className={styles.protocolHead}>Получится в протоколе</div>
              <p>
                <b>Жалобы.</b> Снижение настроения в течение двух недель,
                трудности с засыпанием, средняя продолжительность сна 5,4 ч.
                Пропуски вечернего приёма препарата: 3 за 14 дней.
              </p>
              <p>
                <b>Шкалы.</b> PHQ-9: 14 (самоотчёт). CGI-S: 4. Пациент оценивает
                себя заметно ниже, чем видно на приёме.
              </p>
              <p>
                <b>План.</b> Дневник сна 2 недели. Напоминание о вечерней дозе в
                21:00. Следующий приём через 3 недели.
              </p>
              <div className={styles.protocolFoot}>Пример. Данные вымышленные.</div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- demo (doctor) ---------- */}
      <section id="doctor" className={`${styles.section} ${styles.sectionSoft}`}>
        <div className={`${styles.wrap} ${styles.center}`}>
          <span className={styles.kicker}>Панель врача</span>
          <h2 className={styles.h2}>Что видит врач к началу приёма</h2>
          <p className={styles.lead}>Всё, что пациент отметил между визитами, собрано в одну карту.</p>
        </div>
        <div className={styles.wrap}>
          <DemoTabs />
        </div>
      </section>

      {/* ---------- how it works ---------- */}
      <section className={styles.section}>
        <div className={styles.wrap}>
          <span className={styles.kicker}>Как подключиться</span>
          <h2 className={styles.h2}>Три шага от регистрации до первой динамики</h2>
          <div className={styles.steps}>
            <div className={styles.step}>
              <div className={styles.stepNum}>1</div>
              <h3>Клиника заводит аккаунт</h3>
              <p>
                Регистрация клиники или частной практики, роли администратора и
                врача, приглашение коллег по одноразовой ссылке.
              </p>
            </div>
            <div className={styles.step}>
              <div className={styles.stepNum}>2</div>
              <h3>Пациент подключается по коду</h3>
              <p>
                Пациент открывает бота @tishacarebot, вводит код клиники и
                оказывается связан с врачом. Данные хранятся под псевдонимом.
              </p>
            </div>
            <div className={styles.step}>
              <div className={styles.stepNum}>3</div>
              <h3>Врач назначает и наблюдает</h3>
              <p>
                Врач заносит препараты и схему, бот начинает напоминать. Отметки
                складываются в график, приверженность и список «Требуют
                внимания».
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- patient ---------- */}
      <section id="patient" className={`${styles.section} ${styles.sectionSoft}`}>
        <div className={`${styles.wrap} ${styles.split}`}>
          <div className={styles.phone} aria-hidden="true">
            <div className={styles.phoneHead}>Отметка · шаг 3 из 5</div>
            <div className={styles.phoneBody}>
              <p className={styles.phoneQ}>Как энергия сегодня?</p>
              <div className={styles.phoneOpts}>
                <div className={styles.phoneOpt}>Совсем нет сил</div>
                <div className={styles.phoneOpt}>Ниже обычного</div>
                <div className={`${styles.phoneOpt} ${styles.phoneOptSel}`}>Как обычно</div>
                <div className={styles.phoneOpt}>Больше обычного</div>
              </div>
              <div className={styles.phoneProgress}>
                <i />
              </div>
            </div>
          </div>

          <div>
            <span className={styles.kicker}>Пациенту</span>
            <h2 className={styles.h2}>30 секунд в день, а не дневник на страницу</h2>
            <p className={styles.lead}>
              Mini App внутри Telegram: ничего не нужно скачивать и
              регистрироваться заново.
            </p>
            <ul className={styles.featureList}>
              <li>
                <span className={styles.featureBullet}>✓</span>
                <span>
                  <b>Напоминания о препаратах</b>
                  В нужное время, с отметкой «принял» прямо из сообщения. Схема
                  титрации и дата следующей инъекции всегда перед глазами.
                </span>
              </li>
              <li>
                <span className={styles.featureBullet}>✓</span>
                <span>
                  <b>Короткая отметка</b>
                  Настроение, состояние, энергия, сон. Можно прямо с клавиатуры
                  бота.
                </span>
              </li>
              <li>
                <span className={styles.featureBullet}>✓</span>
                <span>
                  <b>Своя динамика</b>
                  Свой график по своим отметкам, с пояснением, как его читать.
                </span>
              </li>
              <li>
                <span className={styles.featureBullet}>✓</span>
                <span>
                  <b>План на трудный момент</b>
                  Личный кризисный план и телефоны помощи всегда под рукой.
                </span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* ---------- privacy ---------- */}
      <section id="privacy" className={styles.section}>
        <div className={styles.wrap}>
          <span className={styles.kicker}>Приватность и данные</span>
          <h2 className={styles.h2}>Данные пациента защищены на каждом шаге</h2>
          <p className={styles.lead}>
            Речь о самой чувствительной информации, поэтому приватность заложена в
            архитектуру, а не добавлена сверху.
          </p>
          <div className={styles.privacyGrid}>
            <div className={styles.privacyCard}>
              <div className={`${styles.cardIcon} ${styles.cardIconMint}`}>🔑</div>
              <h3>Псевдонимы</h3>
              <p>Записи хранятся под псевдонимами и идентификаторами, без личных данных пациента.</p>
            </div>
            <div className={styles.privacyCard}>
              <div className={styles.cardIcon}>🧩</div>
              <h3>Изолированные контуры</h3>
              <p>Боевые данные отделены от тестовых. Рабочие секреты не покидают продакшен.</p>
            </div>
            <div className={styles.privacyCard}>
              <div className={`${styles.cardIcon} ${styles.cardIconSand}`}>🗂️</div>
              <h3>Контроль у пациента</h3>
              <p>Пациент может отключить напоминания и отвязаться от врача. Связь строится по явному коду.</p>
            </div>
            <div className={styles.privacyCard}>
              <div className={styles.cardIcon}>📤</div>
              <h3>Выгрузка карты</h3>
              <p>Врач выгружает карту пациента в CSV или на печать для истории болезни, без ручного переноса.</p>
            </div>
            <div className={styles.privacyCard}>
              <div className={`${styles.cardIcon} ${styles.cardIconMint}`}>💬</div>
              <h3>Только нужный канал</h3>
              <p>Сообщения идут в одну сторону, от врача к пациенту. Никакой ленты и лишней переписки.</p>
            </div>
            <div className={styles.privacyCard}>
              <div className={`${styles.cardIcon} ${styles.cardIconSand}`}>⚠️</div>
              <h3>Честные оговорки</h3>
              <p>Интерпретации опросников ориентировочные и предназначены врачу. Результат всегда с дисклеймером.</p>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- quotes (placeholder) ---------- */}
      <section className={`${styles.section} ${styles.sectionSoft}`}>
        <div className={`${styles.wrap} ${styles.center}`}>
          <span className={styles.kicker}>Голоса пилота</span>
          <h2 className={styles.h2}>Что говорят на пилоте</h2>
        </div>
        <div className={styles.wrap}>
          <div className={styles.quoteGrid}>
            <div className={styles.quote}>
              <p>«Заготовка под отзыв врача: про то, что перестал полагаться на пересказ и видит пропуски препаратов заранее.»</p>
              <div className={styles.quoteWho}>
                <b>Имя, специальность</b>
                Клиника, город
              </div>
            </div>
            <div className={styles.quote}>
              <p>«Заготовка под отзыв: про то, что протокол приёма собирается за минуты, а не после смены.»</p>
              <div className={styles.quoteWho}>
                <b>Имя, специальность</b>
                Клиника, город
              </div>
            </div>
            <div className={styles.quote}>
              <p>«Заготовка под отзыв пациента: про то, что плотина Тиши помогает не бросать записи.»</p>
              <div className={styles.quoteWho}>
                <b>Имя пациента или инициалы</b>
                Участник пилота
              </div>
            </div>
          </div>
          <p className={styles.placeholderNote}>
            Блок с реальными отзывами появится после первого пилота. Сейчас это
            заготовки, не настоящие цитаты.
          </p>
        </div>
      </section>

      {/* ---------- faq ---------- */}
      <section id="faq" className={styles.section}>
        <div className={styles.wrap}>
          <span className={styles.kicker}>Вопросы</span>
          <h2 className={styles.h2}>Коротко о главном</h2>
          <div className={styles.faq}>
            <details className={styles.faqItem}>
              <summary>Как именно платформа повышает приверженность?</summary>
              <p>
                Тремя путями. Бот напоминает о каждом приёме препарата и
                отметке, а пациент отвечает в одно касание. Плотина Тиши делает
                регулярность видимой и приятной, не наказывая за паузы. Врач
                видит пропуски и падение настроения в триаже сразу, а не на
                следующем приёме, и может написать пациенту.
              </p>
            </details>
            <details className={styles.faqItem}>
              <summary>Что такое режим приёма?</summary>
              <p>
                Пошаговое окно для визита: заметки по ходу беседы, жалобы из
                записей пациента с готовыми формулировками, шкалы (YMRS, CGI-S,
                PHQ-9), решения по терапии с причинами, диагноз по МКБ-10 и план.
                Из этого собирается протокол, а план уходит пациенту в Telegram.
              </p>
            </details>
            <details className={styles.faqItem}>
              <summary>Не превратится ли геймификация в давление на пациента?</summary>
              <p>
                Нет. Награждается только сам факт записи, а не её содержание. Нет
                стриков, штрафов, рейтингов и похвалы за «хорошие» ответы.
                Перерыв замораживает прогресс, но не отнимает его.
              </p>
            </details>
            <details className={styles.faqItem}>
              <summary>Что отмечает пациент и какие есть опросники?</summary>
              <p>
                Ежедневно: настроение, состояние, энергию, сон и приём
                препаратов. Опросники: Бек, PHQ-9, GAD-7, YMRS, MDQ, ASRS, AQ-10,
                MSI-BPD, колесо баланса, когнитивная батарея, а также дневник
                мыслей и дневник сна.
              </p>
            </details>
            <details className={styles.faqItem}>
              <summary>Нужно ли пациенту ставить приложение?</summary>
              <p>
                Нет. Всё работает в Telegram, а иконку можно добавить на экран
                телефона как обычное приложение.
              </p>
            </details>
            <details className={styles.faqItem}>
              <summary>Как это встроится в работу клиники?</summary>
              <p>
                Клиника регистрирует аккаунт, приглашает врачей по ссылке, выдаёт
                пациентам код для подключения. Карту пациента можно выгрузить в
                CSV или на печать для истории болезни.
              </p>
            </details>
          </div>
        </div>
      </section>

      {/* ---------- final cta ---------- */}
      <section className={`${styles.section} ${styles.sectionTight}`}>
        <div className={styles.wrap}>
          <div className={styles.finalCta}>
            <h2>Сделайте приверженность лечению измеримой</h2>
            <p>
              Подключите клинику к пилоту TishaCare: напоминания и отметки
              препаратов, мотивация пациента, триаж и протокол приёма в одной
              платформе.
            </p>
            <div className={styles.finalCtas}>
              <Link href="/register" className={styles.btnPrimary}>
                Подключить клинику
              </Link>
              <a href={BOT_URL} className={styles.btnGhost} target="_blank" rel="noreferrer">
                Посмотреть Mini App
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- footer ---------- */}
      <footer className={styles.footer}>
        <div className={styles.wrap}>
          <div className={styles.footerInner}>
            <div className={styles.brand}>
              <BrandMark />
              TishaCare
            </div>
            <nav className={styles.footerLinks}>
              <Link href="/login">Вход для врача</Link>
              <Link href="/register">Регистрация клиники</Link>
              <a href={BOT_URL} target="_blank" rel="noreferrer">
                Бот для пациента
              </a>
            </nav>
            <p>Платформа ведения пациентов с БАР</p>
          </div>
          <p className={styles.disclaimer}>
            TishaCare не заменяет очную помощь и не ставит диагноз. Интерпретации
            опросников носят ориентировочный характер и предназначены для
            специалиста. В кризисной ситуации обращайтесь в скорую помощь или на
            линию психологической поддержки.
          </p>
        </div>
      </footer>
    </div>
  );
}
