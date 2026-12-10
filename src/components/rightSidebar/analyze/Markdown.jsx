import { colorInk, colorMuted, colorPrimaryHover, colorTrack } from '../sidebarTokens';

// The service returns markdown for the LLM opinion and every chat answer
// (API.md §3.4, §3.5). This renders the subset those texts actually use —
// headings, paragraphs, bullet and numbered lists, bold, italic, inline code
// and links — into React elements, so nothing is ever set as raw HTML.

const INLINE = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g;

function inline(text, keyPrefix) {
  return text.split(INLINE).filter(Boolean).map((part, i) => {
    const key = `${keyPrefix}-${i}`;
    if (/^(\*\*|__).+(\*\*|__)$/.test(part)) {
      return <strong key={key} style={{ fontWeight: 700 }}>{part.slice(2, -2)}</strong>;
    }
    if (/^(\*|_).+(\*|_)$/.test(part)) {
      return <em key={key}>{part.slice(1, -1)}</em>;
    }
    if (/^`.+`$/.test(part)) {
      return (
        <code key={key} className="px-1 rounded text-[10px]" style={{ background: colorTrack }}>
          {part.slice(1, -1)}
        </code>
      );
    }
    const link = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    if (link) {
      const [, label, href] = link;
      // Only plain web links; anything else stays as the text it was.
      if (/^https?:\/\//i.test(href)) {
        return (
          <a key={key} href={href} target="_blank" rel="noopener noreferrer" style={{ color: colorPrimaryHover, textDecoration: 'underline' }}>
            {label}
          </a>
        );
      }
      return <span key={key}>{part}</span>;
    }
    return <span key={key}>{part}</span>;
  });
}

function parseBlocks(text) {
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let paragraph = [];
  let list = null;

  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push({ type: 'p', text: paragraph.join(' ') });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) {
      blocks.push(list);
      list = null;
    }
  };

  lines.forEach((raw) => {
    const line = raw.trim();
    if (!line) {
      flushParagraph();
      flushList();
      return;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({ type: 'h', level: heading[1].length, text: heading[2] });
      return;
    }
    const bullet = line.match(/^[-*+]\s+(.*)$/);
    if (bullet) {
      flushParagraph();
      if (list?.type !== 'ul') { flushList(); list = { type: 'ul', items: [] }; }
      list.items.push(bullet[1]);
      return;
    }
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (numbered) {
      flushParagraph();
      if (list?.type !== 'ol') { flushList(); list = { type: 'ol', items: [] }; }
      list.items.push(numbered[1]);
      return;
    }
    flushList();
    paragraph.push(line);
  });

  flushParagraph();
  flushList();
  return blocks;
}

export default function Markdown({ text, size = 11 }) {
  if (!text) return null;
  const blocks = parseBlocks(text);

  return (
    <div className="space-y-2" style={{ fontSize: `${size}px`, color: colorInk, lineHeight: 1.55 }}>
      {blocks.map((block, i) => {
        if (block.type === 'h') {
          return (
            <h4
              key={i}
              className="font-bold"
              style={{ fontSize: `${block.level <= 2 ? size + 1 : size}px`, color: block.level <= 2 ? colorInk : colorMuted }}
            >
              {inline(block.text, `h${i}`)}
            </h4>
          );
        }
        if (block.type === 'ul' || block.type === 'ol') {
          const List = block.type === 'ul' ? 'ul' : 'ol';
          return (
            <List key={i} className={`pl-4 space-y-1 ${block.type === 'ul' ? 'list-disc' : 'list-decimal'}`}>
              {block.items.map((item, j) => <li key={j}>{inline(item, `l${i}-${j}`)}</li>)}
            </List>
          );
        }
        return <p key={i}>{inline(block.text, `p${i}`)}</p>;
      })}
    </div>
  );
}
