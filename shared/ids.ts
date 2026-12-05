export function newId(): string {
  const cryptoObject = globalThis.crypto;
  if (typeof cryptoObject?.getRandomValues === "function") {
    const bytes = new Uint8Array(10);
    cryptoObject.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
      "",
    );
  }
  return Array.from({ length: 20 }, () =>
    Math.floor(Math.random() * 16).toString(16),
  ).join("");
}
