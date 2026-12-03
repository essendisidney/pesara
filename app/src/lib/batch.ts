// Reads a pasted list of people (a WhatsApp message, an Excel or Google Sheets copy, or typed lines)
// into names and Kenyan phone numbers, so an officer can register a whole chama in one go.
// One person per line; the phone can sit anywhere in the line, in any common format.

export type ListRow = { line: number; name: string; phone: string | null; problem: string | null };

const PHONE = /(?:\+?254|0)[\s.-]*[17](?:[\s.-]*\d){8}/;

function normalize(raw: string): string | null {
  const d = raw.replace(/\D/g, '');
  const local = d.startsWith('254') ? d.slice(3) : d.startsWith('0') ? d.slice(1) : d;
  return /^[17]\d{8}$/.test(local) ? `254${local}` : null;
}

function cleanName(s: string): string {
  return s
    .replace(/^\s*(?:\d{1,3}\s*[.)\-:]|[-•*·])\s*/, '') // "1." "2)" "-" "•" list markers
    .replace(/[\t|,;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.\-–]+|[\s.\-–]+$/g, '')
    .trim();
}

export function readMemberList(text: string): ListRow[] {
  const rows: ListRow[] = [];
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((raw, i) => {
    // WhatsApp copies start each line with "[03/12, 10:20] Mary:" — drop that.
    const line = raw.replace(/^\s*\[[^\]]*\]\s*[^:]{1,40}:\s*/, '');
    if (!line.trim()) return;
    const m = line.match(PHONE);
    const name = cleanName(m ? line.replace(m[0], ' ') : line);
    if (!m) {
      // A header row such as "Name  Phone" is not a person.
      if (/\bname\b/i.test(name) && /\b(phone|number|simu)\b/i.test(name)) return;
      rows.push({ line: i + 1, name, phone: null, problem: 'No phone number' });
      return;
    }
    const phone = normalize(m[0]);
    let problem: string | null = null;
    if (!phone) problem = 'Phone number is not a Kenyan mobile';
    else if (name.length < 2) problem = 'No name';
    else if (seen.has(phone)) problem = 'Listed twice';
    if (phone && !problem) seen.add(phone);
    rows.push({ line: i + 1, name, phone, problem });
  });
  return rows;
}
