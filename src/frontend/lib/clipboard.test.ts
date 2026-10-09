import { afterEach, expect, test } from "bun:test";

import { copyToClipboard, extractPastedImage } from "./clipboard";

const originalWindow = globalThis.window;
const originalDocument = globalThis.document;
const originalNavigator = globalThis.navigator;

afterEach(() => {
  globalThis.window = originalWindow;
  globalThis.document = originalDocument;
  globalThis.navigator = originalNavigator;
});

test("returns false when window is undefined", async () => {
  // @ts-expect-error test override
  delete globalThis.window;
  const result = await copyToClipboard("hello");
  expect(result).toBe(false);
});

test("uses navigator.clipboard.writeText when available (secure context / HTTPS)", async () => {
  let copiedText = "";
  globalThis.window = {} as unknown as Window & typeof globalThis;
  globalThis.navigator = {
    clipboard: {
      writeText: async (text: string) => {
        copiedText = text;
      }
    }
  } as unknown as Navigator;

  const result = await copyToClipboard("https-text");
  expect(result).toBe(true);
  expect(copiedText).toBe("https-text");
});

test("falls back to document.execCommand when navigator.clipboard is undefined (LAN HTTP)", async () => {
  globalThis.window = {} as unknown as Window & typeof globalThis;
  globalThis.navigator = {} as unknown as Navigator;

  let execCommandArg = "";
  const children: unknown[] = [];
  const fakeTextarea = {
    value: "",
    style: {},
    setAttribute: () => {},
    select: () => {},
    setSelectionRange: () => {}
  };

  globalThis.document = {
    body: {
      appendChild: (el: unknown) => {
        children.push(el);
        return el;
      },
      removeChild: (el: unknown) => {
        const index = children.indexOf(el);
        if (index !== -1) children.splice(index, 1);
        return el;
      }
    },
    createElement: () => fakeTextarea,
    execCommand: (command: string) => {
      execCommandArg = command;
      return true;
    }
  } as unknown as Document;

  const result = await copyToClipboard("lan-http-text");
  expect(result).toBe(true);
  expect(execCommandArg).toBe("copy");
  expect(fakeTextarea.value).toBe("lan-http-text");
  expect(children.length).toBe(0);
});

test("falls back to execCommand if navigator.clipboard.writeText throws", async () => {
  globalThis.window = {} as unknown as Window & typeof globalThis;
  globalThis.navigator = {
    clipboard: {
      writeText: async () => {
        throw new Error("NotAllowedError");
      }
    }
  } as unknown as Navigator;

  let execCommandCalled = false;
  globalThis.document = {
    body: {
      appendChild: (el: unknown) => el,
      removeChild: (el: unknown) => el
    },
    createElement: () => ({
      value: "",
      style: {},
      setAttribute: () => {},
      select: () => {},
      setSelectionRange: () => {}
    }),
    execCommand: () => {
      execCommandCalled = true;
      return true;
    }
  } as unknown as Document;

  const result = await copyToClipboard("fallback-text");
  expect(result).toBe(true);
  expect(execCommandCalled).toBe(true);
});

test("returns false if document.execCommand fails or throws", async () => {
  globalThis.window = {} as unknown as Window & typeof globalThis;
  globalThis.navigator = {} as unknown as Navigator;
  globalThis.document = {
    body: {
      appendChild: (el: unknown) => el,
      removeChild: (el: unknown) => el
    },
    createElement: () => ({
      value: "",
      style: {},
      setAttribute: () => {},
      select: () => {},
      setSelectionRange: () => {}
    }),
    execCommand: () => {
      throw new Error("SecurityError");
    }
  } as unknown as Document;

  const result = await copyToClipboard("fail-text");
  expect(result).toBe(false);
});

test("extractPastedImage returns null when clipboardData or items is missing or empty", () => {
  expect(extractPastedImage(null)).toBeNull();
  expect(extractPastedImage({})).toBeNull();
  expect(extractPastedImage({ items: { length: 0 } })).toBeNull();
});

test("extractPastedImage returns the file from an image item and picks the first match", () => {
  const file1 = new File(["bytes1"], "screenshot.png", { type: "image/png" });
  const file2 = new File(["bytes2"], "photo.jpg", { type: "image/jpeg" });

  const result = extractPastedImage({
    items: [
      {
        kind: "file",
        type: "image/png",
        getAsFile: () => file1
      },
      {
        kind: "file",
        type: "image/jpeg",
        getAsFile: () => file2
      }
    ]
  });

  expect(result).toBe(file1);
});

test("extractPastedImage skips kind: 'string' and non-image files", () => {
  const imageFile = new File(["image"], "pic.png", { type: "image/png" });
  const pdfFile = new File(["pdf"], "doc.pdf", { type: "application/pdf" });

  const result = extractPastedImage({
    items: [
      {
        kind: "string",
        type: "text/plain",
        getAsFile: () => null
      },
      {
        kind: "string",
        type: "image/png",
        getAsFile: () => imageFile
      },
      {
        kind: "file",
        type: "application/pdf",
        getAsFile: () => pdfFile
      },
      {
        kind: "file",
        type: "image/png",
        getAsFile: () => imageFile
      }
    ]
  });

  expect(result).toBe(imageFile);
});

test("extractPastedImage skips items where getAsFile returns null and continues scanning", () => {
  const imageFile = new File(["image"], "pic.webp", { type: "image/webp" });

  const result = extractPastedImage({
    items: [
      {
        kind: "file",
        type: "image/png",
        getAsFile: () => null
      },
      {
        kind: "file",
        type: "image/webp",
        getAsFile: () => imageFile
      }
    ]
  });

  expect(result).toBe(imageFile);
});

test("extractPastedImage returns null if all image getAsFile calls return null", () => {
  const result = extractPastedImage({
    items: [
      {
        kind: "file",
        type: "image/png",
        getAsFile: () => null
      }
    ]
  });

  expect(result).toBeNull();
});

test("extractPastedImage supports non-array array-like items object", () => {
  const file = new File(["bytes"], "pasted.png", { type: "image/png" });
  const arrayLikeItems = {
    length: 1,
    0: {
      kind: "file",
      type: "image/png",
      getAsFile: () => file
    }
  };

  const result = extractPastedImage({ items: arrayLikeItems });
  expect(result).toBe(file);
});
