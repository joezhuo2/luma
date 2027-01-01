export const words = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

export const phrase = (name: string) => (name.trim().length > 2 ? words(name) : null);

export const holds = (text: string, name: string) => {
  const wanted = phrase(name);
  return !!wanted && words(text).includes(wanted);
};
