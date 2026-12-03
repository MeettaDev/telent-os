// The six reactions (13.1). The Stream type is the stored value; the mobile app uses the same map.
export const reactionOptions = [
  { type: "like", emoji: "👍" },
  { type: "love", emoji: "❤️" },
  { type: "haha", emoji: "😂" },
  { type: "wow", emoji: "😮" },
  { type: "sad", emoji: "😢" },
  { type: "pray", emoji: "🙏" },
] as const;

export const reactionTypeFor = (emoji: string) =>
  reactionOptions.find((option) => option.emoji === emoji)?.type;
