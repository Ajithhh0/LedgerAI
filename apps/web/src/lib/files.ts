export const toBase64 = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("That file couldn't be read. Choose it again."));
    reader.readAsDataURL(file);
  });

const LONGEST_SIDE = 2400;

/** A photo as a JPEG of a sensible size, upright, whatever format the phone took it in. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const unreadable = new Error("That photo couldn't be opened. Try another one.");
  const image = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw unreadable;
  });
  const scale = Math.min(1, LONGEST_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(unreadable)), "image/jpeg", 0.9),
  );
}
