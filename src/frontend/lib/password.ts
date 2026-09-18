const PASSWORD_ALPHABET =
  "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generatePassword(length = 16): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return [...bytes]
    .map(byte => PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length])
    .join("");
}
