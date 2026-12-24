const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' };

export function decode(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => ENTITIES[name]).trim();
}

/** Text of the first element with this name: <modelName>AVR-X1600H</modelName> */
export function elementText(xml: string, name: string): string | undefined {
  const match = new RegExp(`<${name}(?:\\s[^>]*)?>([^<]*)</${name}>`).exec(xml);
  return match ? decode(match[1]) : undefined;
}

/** The content of every element with this name. The element can not contain itself. */
export function blocks(xml: string, name: string): string[] {
  return [...xml.matchAll(new RegExp(`<${name}>(.*?)</${name}>`, 'gs'))].map(match => match[1]);
}

/** Value on a status page: <Power><value>ON</value></Power> */
export function statusValue(xml: string, name: string): string | undefined {
  const match = new RegExp(`<${name}>\\s*<value>([^<]*)</value>`).exec(xml);
  return match ? decode(match[1]) : undefined;
}
