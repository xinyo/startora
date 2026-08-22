import type { SVGProps } from "react";
import { useTranslation } from "react-i18next";

function GitHubIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 256 250" fill="currentColor" {...props}>
      <path d="M128 0C57.3 0 0 57.3 0 128c0 56.6 36.7 104.5 87.5 121.5 6.4 1.2 8.7-2.8 8.7-6.2 0-3-.1-13.1-.2-23.8-35.6 7.7-43.1-15.1-43.1-15.1-5.8-14.8-14.2-18.7-14.2-18.7-11.6-7.9.9-7.8.9-7.8 12.9.9 19.6 13.2 19.6 13.2 11.4 19.6 29.9 13.9 37.2 10.6 1.1-8.3 4.5-13.9 8.1-17.1-28.4-3.2-58.3-14.2-58.3-63.3 0-14 5-25.4 13.2-34.4-1.3-3.2-5.7-16.2 1.2-33.9 0 0 10.7-3.4 35.2 13.1 10.2-2.8 21.2-4.3 32-4.3 10.9 0 21.8 1.5 32.1 4.3 24.4-16.6 35.2-13.1 35.2-13.1 7 17.6 2.6 30.7 1.3 33.9 8.2 9 13.2 20.4 13.2 34.4 0 49.2-29.9 60-58.4 63.2 4.6 4 8.7 11.8 8.7 23.7 0 17.1-.1 30.9-.1 35.1 0 3.4 2.3 7.4 8.8 6.1C219.4 232.5 256 184.5 256 128 256 57.3 198.7 0 128 0Z" />
    </svg>
  );
}

function DockerHubIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 256 185" fill="currentColor" {...props}>
      <path d="M250.7 70.5c-5.8-4-19-5.5-29.3-3.5-1.2-10-6.7-18.7-16.3-26.5l-5.5-4-3.8 5.8c-4.8 7.5-7.2 18-6.5 28 .2 3.5 1.4 9.7 5 15.2-3.4 2-10.3 4.5-19.5 4.5H1.2l-.5 2c-1.7 10-1.7 41.2 18 65.2 14.9 18.3 37 27.5 66 27.5 63 0 109.6-30.2 131.4-85 8.7.3 27.2 0 36.5-18.7.3-.5.8-1.5 2.4-5.3l1-2-5.3-3.2ZM140 0h-26.4v25H140V0Zm0 30h-26.4v25H140V30Zm-31.2 0H82.3v25h26.5V30Zm-31.3 0H51.1v25h26.4V30ZM46.3 60H19.9v25h26.4V60Zm31.2 0H51.1v25h26.4V60Zm31.3 0H82.3v25h26.5V60Zm31.2 0h-26.4v25H140V60Zm31.2 0h-26.4v25h26.4V60Z" />
    </svg>
  );
}

export function Footer() {
  const { t } = useTranslation();

  return (
    <footer className="dashboard-footer">
      <nav className="dashboard-footer-links" aria-label={t("footer.links")}>
        <a
          className="dashboard-footer-link"
          href="https://github.com/xinyo/startora"
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("footer.githubAria")}
        >
          <GitHubIcon aria-hidden="true" />
          <span>{t("footer.github")}</span>
        </a>
        <a
          className="dashboard-footer-link"
          href="https://hub.docker.com/r/xinyo/startora"
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("footer.dockerHubAria")}
        >
          <DockerHubIcon aria-hidden="true" />
          <span>{t("footer.dockerHub")}</span>
        </a>
      </nav>
    </footer>
  );
}
