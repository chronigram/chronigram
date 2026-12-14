import { CheckCircle2, ExternalLink } from "lucide-react";

import type { SystemAbout } from "@/backend/modules/system/model";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle
} from "@/frontend/components/ui/dialog";

import { formatAppVersion } from "../system/format";

const TAGLINE =
  "Self-hosted, private photo timeline for families and small communities.";

const RELEASES_URL = "https://github.com/chronigram/chronigram/releases";

const LINKS = [
  { label: "Docs", href: "https://chronigram.pages.dev/docs" },
  { label: "Roadmap", href: "https://chronigram.pages.dev/roadmap" },
  { label: "GitHub", href: "https://github.com/chronigram/chronigram" }
] as const;

export function AboutDialog({
  open,
  onOpenChange,
  about,
  isError
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  about: SystemAbout | undefined;
  isError: boolean;
}) {
  const update = about?.update;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md!">
        <div className="flex flex-col items-center gap-5 text-center sm:flex-row sm:items-start sm:text-left">
          <img
            src="/logo.svg"
            alt=""
            aria-hidden="true"
            className="size-16 shrink-0"
          />
          <div className="flex min-w-0 flex-1 flex-col items-center gap-3 sm:items-start">
            <DialogTitle className="sr-only">About Chronigram</DialogTitle>
            <div className="flex flex-col items-center gap-1.5 sm:items-start">
              <img
                src="/logotype.svg"
                alt="Chronigram"
                width={206}
                height={56}
                className="h-9 w-auto dark:hidden"
              />
              <img
                src="/logotype-dark.svg"
                alt="Chronigram"
                width={206}
                height={56}
                className="hidden h-9 w-auto dark:block"
              />
              {about?.version ? (
                <p className="font-mono text-xs text-muted-foreground">
                  {formatAppVersion(about.version)}
                </p>
              ) : isError ? (
                <p className="font-mono text-xs text-muted-foreground">
                  Version unavailable
                </p>
              ) : null}
            </div>
            {update?.status === "up-to-date" && (
              <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
                Chronigram is up to date
              </p>
            )}
            {update?.status === "available" && (
              <div className="flex w-full flex-col items-center gap-1.5 rounded-md border bg-muted/45 px-3 py-2.5 sm:items-start">
                <p className="text-sm font-medium">
                  New version {formatAppVersion(update.latestVersion)} available
                </p>
                <a
                  href={update.releaseUrl ?? RELEASES_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
                >
                  View release
                  <ExternalLink aria-hidden="true" className="size-3.5" />
                </a>
              </div>
            )}
            <DialogDescription>{TAGLINE}</DialogDescription>
            <nav
              aria-label="Chronigram links"
              className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 pt-1 text-sm sm:justify-start"
            >
              {LINKS.map(link => (
                <a
                  key={link.label}
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  {link.label}
                </a>
              ))}
            </nav>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
