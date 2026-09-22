import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { useDebounce } from "@uidotdev/usehooks";
import { Search, X } from "lucide-react";

import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { cn } from "@/frontend/lib/utils";

import { DEFAULT_DEBOUNCE_MS, MIN_SEARCH_QUERY_LENGTH } from "./constants";
import { searchableQuery } from "./search";

export type SearchBarProps = {
  minLength?: number;
  delayMs?: number;
  placeholder?: string;
  onChange?: (query: string) => void;
  className?: string;
};

export function SearchBar({
  minLength = MIN_SEARCH_QUERY_LENGTH,
  delayMs = DEFAULT_DEBOUNCE_MS,
  placeholder = "Search…",
  onChange,
  className
}: SearchBarProps) {
  const [value, setValue] = useState("");
  const debouncedValue = useDebounce(value, delayMs);
  const lastEmittedRef = useRef<string | null>(null);

  useEffect(() => {
    const settled = searchableQuery(debouncedValue, minLength);
    if (lastEmittedRef.current !== settled) {
      lastEmittedRef.current = settled;
      onChange?.(settled);
    }
  }, [debouncedValue, minLength, onChange]);

  function handleClear() {
    setValue("");
    if (lastEmittedRef.current !== "") {
      lastEmittedRef.current = "";
      onChange?.("");
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.currentTarget.blur();
    }
  }

  return (
    <div data-slot="search-bar" className={cn("relative w-full", className)}>
      <Search
        aria-hidden="true"
        className="text-muted-foreground pointer-events-none absolute inset-y-0 left-3 my-auto size-4"
      />
      <Input
        type="text"
        value={value}
        onChange={e => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        maxLength={100}
        className="pl-9 pr-9"
      />
      {value.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground absolute inset-y-0 right-1 my-auto hover:bg-transparent dark:hover:bg-transparent"
          onClick={handleClear}
          aria-label="Clear search"
        >
          <X className="size-4" />
        </Button>
      )}
    </div>
  );
}
