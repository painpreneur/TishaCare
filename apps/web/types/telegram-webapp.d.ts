export {};

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData: string;
        version: string;
        platform: string;
        colorScheme: "light" | "dark";
        isFullscreen?: boolean;
        ready: () => void;
        expand: () => void;
        openTelegramLink?: (url: string) => void;
        isVersionAtLeast: (version: string) => boolean;
        requestFullscreen?: () => void;
        disableVerticalSwipes?: () => void;
        setHeaderColor?: (color: string) => void;
        setBackgroundColor?: (color: string) => void;
        setBottomBarColor?: (color: string) => void;
      };
    };
  }
}
