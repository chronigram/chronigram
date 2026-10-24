import {
  getCroppedFile,
  loadImageSize
} from "@/frontend/components/crop/crop-image";

type ReencodeOptions = {
  loadImageSize?: (url: string) => Promise<{ width: number; height: number }>;
  getCroppedFile?: typeof getCroppedFile;
};

export async function ensureServerDecodable(
  file: File,
  decodable: ReadonlySet<string>,
  options: ReencodeOptions = {}
): Promise<File> {
  if (decodable.has(file.type)) {
    return file;
  }

  const loadSize = options.loadImageSize ?? loadImageSize;
  const cropFile = options.getCroppedFile ?? getCroppedFile;

  const url = URL.createObjectURL(file);
  try {
    const { width, height } = await loadSize(url);
    return await cropFile(url, { x: 0, y: 0, width, height }, file.name);
  } finally {
    URL.revokeObjectURL(url);
  }
}
