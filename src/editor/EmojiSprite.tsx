import { emojiCell, emojiDef, emojiFrame, emojiRows, emojiUrl } from '../../shared/emojis';

/** One frame of an animated emoji, cut from its sprite sheet. Sized in container width units. */
export function EmojiFrame({ id, frame, size, style }: { id: string; frame: number; size: number; style?: React.CSSProperties }) {
  const d = emojiDef(id);
  if (!d) return null;
  const { col, row } = emojiCell(d, frame), rows = emojiRows(d);
  return (
    <div className="emoji-frame" style={{
      width: `${size}cqw`, height: `${size}cqw`, backgroundImage: `url(${emojiUrl(d)})`,
      backgroundSize: `${d.cols * 100}% ${rows * 100}%`,
      backgroundPosition: `${d.cols > 1 ? (col / (d.cols - 1)) * 100 : 0}% ${rows > 1 ? (row / (rows - 1)) * 100 : 0}%`,
      ...style,
    }} />
  );
}

export function PlayingEmoji({ id, t, start, size, style }: { id: string; t: number; start: number; size: number; style?: React.CSSProperties }) {
  const d = emojiDef(id);
  return d ? <EmojiFrame id={id} frame={emojiFrame(d, t - start)} size={size} style={style} /> : null;
}
