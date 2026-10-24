import {
  ACCEPTED_IMAGE_TYPES,
  DEFAULT_DECODABLE_IMAGE_TYPES,
  type AcceptedImageType
} from "./constants";

const PROBE_FIXTURES: Record<AcceptedImageType, string> = {
  "image/jpeg":
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDi6KKK+ZP3E//Z",
  "image/png":
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==",
  "image/gif": "R0lGODdhAgACAIEAAP8AAAAAAAAAAAAAACwAAAAAAgACAAAIBgABCAQQEAA7",
  "image/webp":
    "UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoCAAIAAUAmJaACdLoB+AADsAD+8ut//NgVzXPv9//S4P0uD9Lg/9KQAAA=",
  "image/avif":
    "AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAAD5bWV0YQAAAAAAAAAvaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAFBpY3R1cmVIYW5kbGVyAAAAAA5waXRtAAAAAAABAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAASEAAAAgAAAAKGlpbmYAAAAAAAEAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAAGppcHJwAAAAS2lwY28AAAAUaXNwZQAAAAAAAAACAAAAAgAAABBwaXhpAAAAAAMICAgAAAAMYXYxQ4EADAAAAAATY29scm5jbHgAAgACAAIAAAAAF2lwbWEAAAAAAAAAAQABBAECgwQAAAAobWRhdAoJAAAAAAZ9fMAgMhMQAMAAAAKAAAIDUu3nF/TzRaYg"
};

type ImageDecoder = (buffer: Buffer) => Promise<unknown>;

const defaultDecoder: ImageDecoder = async (buffer: Buffer) => {
  return await new Bun.Image(buffer).metadata();
};

let cachedDecodableImageTypes: AcceptedImageType[] | null = null;

export async function probeImageDecodeSupport(
  decoder: ImageDecoder = defaultDecoder
): Promise<Record<AcceptedImageType, boolean>> {
  const result: Record<AcceptedImageType, boolean> = {
    "image/jpeg": false,
    "image/png": false,
    "image/gif": false,
    "image/webp": false,
    "image/avif": false
  };

  for (const type of ACCEPTED_IMAGE_TYPES) {
    try {
      const b64 = PROBE_FIXTURES[type];
      const buffer = Buffer.from(b64, "base64");
      await decoder(buffer);
      result[type] = true;
    } catch {
      result[type] = false;
    }
  }

  if (decoder === defaultDecoder) {
    cachedDecodableImageTypes = ACCEPTED_IMAGE_TYPES.filter(
      type => result[type]
    );
  }
  return result;
}

export function getDecodableImageTypes(): AcceptedImageType[] {
  if (cachedDecodableImageTypes !== null) {
    return cachedDecodableImageTypes;
  }
  return [...DEFAULT_DECODABLE_IMAGE_TYPES];
}

export function _resetCachedDecodableImageTypesForTest(): void {
  cachedDecodableImageTypes = null;
}
