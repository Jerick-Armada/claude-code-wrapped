const CURSES = /(?<![\p{L}\d])(f+u+c+k\p{L}*|wtf|shit\p{L}*|bullshit|damn\p{L}*|goddamn|bitch\p{L}*|asshole|crap|bastard|dumbass|stupid|idiot|putang ?ina\p{L}*|tang ?ina\p{L}*|puta|gago|bobo|tanga|ulol|bwisit|buwisit|punyeta|pakshet|hayop ka|lintik)(?![\p{L}\d])/giu;
const BLAME = /(?<![\p{L}\d])(you broke|you(?:'re| are| were) wrong|that(?:'s| is) wrong|your fault|(?<!(?:can|could|will|would|should|if|please) )you (?:keep|kept) \p{L}+ing|i (?:already )?told you|why did you|you never (?!know)\p{L}+|you forgot|you ignored|you missed|not what i asked|you messed|you lied)(?![\p{L}\d])/giu;

export function temper(text) {
  const plain = text.replaceAll('’', "'");
  return {
    curses: (plain.match(CURSES) ?? []).map((w) => w.toLowerCase()),
    blames: (plain.match(BLAME) ?? []).length,
  };
}

// Only the person's own words: no pasted text, quotes, code or notes added by tools.
export const ownWords = (text) =>
  text
    .replace(/<(pasted_content|system-reminder)\b[^>]*>[\s\S]*?<\/\1[^>]*>/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/^>.*$/gm, '')
    .trim();

// One message a person typed. Very long ones are almost always pasted, so they don't count.
export function typedEntry(id, epochSec, text) {
  const own = ownWords(text);
  return own && own.length <= 3000 ? { id, epochSec, ...temper(own) } : null;
}
