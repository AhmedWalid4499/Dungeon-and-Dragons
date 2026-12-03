import { randomUUID } from 'node:crypto';
import { zip } from './zip';

/**
 * Turn Storybook chapters into an EPUB (e-readers, Kindle via Send to Kindle, Apple Books)
 * or a Word document. Chapter text is plain paragraphs separated by blank lines, with
 * *italics*, **bold** and "* * *" scene breaks.
 */
export interface Book {
  title: string;
  author: string;
  subtitle?: string;
  chapters: { title: string; body: string }[];
  cover?: { bytes: Buffer; mime: string } | null;
}

type Run = { text: string; i?: boolean; b?: boolean };
type Block = { kind: 'p'; runs: Run[] } | { kind: 'break' };

export function parseText(body: string): Block[] {
  const out: Block[] = [];
  for (const raw of body.replace(/\r/g, '').split(/\n\s*\n/)) {
    const para = raw.replace(/\s*\n\s*/g, ' ').trim();
    if (!para) continue;
    if (/^(\*\s*){3,}$|^-{3,}$|^#{1,6}\s*$/.test(para)) { out.push({ kind: 'break' }); continue; }
    out.push({ kind: 'p', runs: inline(para.replace(/^#{1,6}\s+/, '')) });
  }
  return out;
}

function inline(text: string): Run[] {
  const runs: Run[] = [];
  const re = /\*\*(.+?)\*\*|\*(?!\s)(.+?)\*|_(?!\s)(.+?)_/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) runs.push({ text: text.slice(last, m.index) });
    if (m[1]) runs.push({ text: m[1], b: true });
    else runs.push({ text: m[2] ?? m[3], i: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) runs.push({ text: text.slice(last) });
  return runs;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Characters XML does not allow.
const xmlSafe = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '');
const x = (s: string) => esc(xmlSafe(s));

export const fileName = (title: string, ext: string) => `${(title || 'Storybook').replace(/[^\p{L}\p{N} '\-]+/gu, '').trim().slice(0, 80) || 'Storybook'}.${ext}`;

// ---------- EPUB ----------

const CSS = `body { font-family: Georgia, serif; line-height: 1.5; margin: 0 5%; }
h1 { font-size: 1.6em; text-align: center; margin: 2em 0 1.5em; font-weight: normal; letter-spacing: 0.04em; }
p { margin: 0; text-indent: 1.3em; text-align: justify; }
h1 + p, .break + p { text-indent: 0; }
.break { text-align: center; margin: 1em 0; }
.title { text-align: center; margin-top: 25%; }
.title h1 { font-size: 2.2em; margin: 0 0 0.4em; }
.title .sub { font-style: italic; margin-bottom: 2em; }
.title .by { font-size: 1.1em; }
.cover { text-align: center; margin: 0; padding: 0; }
.cover img { max-width: 100%; max-height: 100%; }`;

const page = (title: string, body: string) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
<head><meta charset="UTF-8"/><title>${x(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
${body}
</body>
</html>`;

const htmlRuns = (runs: Run[]) => runs.map((r) => (r.b ? `<b>${x(r.text)}</b>` : r.i ? `<i>${x(r.text)}</i>` : x(r.text))).join('');

export function epub(book: Book): Buffer {
  const id = `urn:uuid:${randomUUID()}`;
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const chapters = book.chapters.map((c, i) => ({
    file: `chapter-${i + 1}.xhtml`,
    title: c.title || `Chapter ${i + 1}`,
    html: page(c.title || `Chapter ${i + 1}`, `<section epub:type="chapter"><h1>${x(c.title || `Chapter ${i + 1}`)}</h1>\n${parseText(c.body)
      .map((b) => (b.kind === 'break' ? '<p class="break">* * *</p>' : `<p>${htmlRuns(b.runs)}</p>`)).join('\n')}</section>`),
  }));
  const coverExt = book.cover ? (book.cover.mime === 'image/png' ? 'png' : book.cover.mime === 'image/webp' ? 'webp' : book.cover.mime === 'image/gif' ? 'gif' : 'jpg') : '';
  const titlePage = page(book.title, `<section epub:type="titlepage" class="title"><h1>${x(book.title)}</h1>${book.subtitle ? `<p class="sub">${x(book.subtitle)}</p>` : ''}<p class="by">${x(book.author)}</p></section>`);
  const nav = page('Contents', `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>\n${chapters.map((c) => `<li><a href="${c.file}">${x(c.title)}</a></li>`).join('\n')}\n</ol></nav>`);
  const ncx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="${id}"/></head>
<docTitle><text>${x(book.title)}</text></docTitle>
<navMap>
${chapters.map((c, i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${x(c.title)}</text></navLabel><content src="${c.file}"/></navPoint>`).join('\n')}
</navMap>
</ncx>`;
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="en">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">${id}</dc:identifier>
<dc:title>${x(book.title)}</dc:title>
<dc:creator>${x(book.author)}</dc:creator>
<dc:language>en</dc:language>
<meta property="dcterms:modified">${modified}</meta>
${book.cover ? '<meta name="cover" content="cover-image"/>' : ''}
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="css" href="style.css" media-type="text/css"/>
${book.cover ? `<item id="cover-image" href="cover.${coverExt}" media-type="${book.cover.mime}" properties="cover-image"/>\n<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>` : ''}
<item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>
${chapters.map((c, i) => `<item id="c${i + 1}" href="${c.file}" media-type="application/xhtml+xml"/>`).join('\n')}
</manifest>
<spine toc="ncx">
${book.cover ? '<itemref idref="cover"/>' : ''}
<itemref idref="title"/>
<itemref idref="nav"/>
${chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('\n')}
</spine>
</package>`;
  return zip([
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    { name: 'META-INF/container.xml', data: `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>` },
    { name: 'OEBPS/content.opf', data: opf },
    { name: 'OEBPS/toc.ncx', data: ncx },
    { name: 'OEBPS/nav.xhtml', data: nav },
    { name: 'OEBPS/style.css', data: CSS },
    ...(book.cover ? [
      { name: `OEBPS/cover.${coverExt}`, data: book.cover.bytes, store: true },
      { name: 'OEBPS/cover.xhtml', data: page('Cover', `<div class="cover"><img src="cover.${coverExt}" alt="Cover"/></div>`) },
    ] : []),
    { name: 'OEBPS/title.xhtml', data: titlePage },
    ...chapters.map((c) => ({ name: `OEBPS/${c.file}`, data: c.html })),
  ]);
}

// ---------- Word (.docx) ----------

const wRuns = (runs: Run[]) => runs.map((r) =>
  `<w:r>${r.b || r.i ? `<w:rPr>${r.b ? '<w:b/>' : ''}${r.i ? '<w:i/>' : ''}</w:rPr>` : ''}<w:t xml:space="preserve">${x(r.text)}</w:t></w:r>`).join('');
const wPara = (style: string, inner: string, pageBreakBefore = false) =>
  `<w:p><w:pPr><w:pStyle w:val="${style}"/>${pageBreakBefore ? '<w:pageBreakBefore/>' : ''}</w:pPr>${inner}</w:p>`;

export function docx(book: Book): Buffer {
  const body: string[] = [
    wPara('Title', wRuns([{ text: book.title }])),
    ...(book.subtitle ? [wPara('Subtitle', wRuns([{ text: book.subtitle }]))] : []),
    wPara('Author', wRuns([{ text: book.author }])),
  ];
  for (const c of book.chapters) {
    body.push(wPara('Heading1', wRuns([{ text: c.title || 'Chapter' }]), true));
    let first = true;
    for (const b of parseText(c.body)) {
      if (b.kind === 'break') { body.push(wPara('SceneBreak', wRuns([{ text: '* * *' }]))); first = true; continue; }
      body.push(wPara(first ? 'FirstParagraph' : 'BodyText', wRuns(b.runs)));
      first = false;
    }
  }
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W}><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const font = '<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia"/>';
  const style = (id: string, name: string, ppr: string, rpr: string) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}>
<w:docDefaults><w:rPrDefault><w:rPr>${font}<w:sz w:val="24"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
${style('Title', 'Title', '<w:jc w:val="center"/><w:spacing w:before="3000" w:after="240"/>', '<w:sz w:val="56"/>')}
${style('Subtitle', 'Subtitle', '<w:jc w:val="center"/><w:spacing w:after="480"/>', '<w:i/><w:sz w:val="28"/>')}
${style('Author', 'Author', '<w:jc w:val="center"/>', '<w:sz w:val="28"/>')}
${style('Heading1', 'heading 1', '<w:keepNext/><w:jc w:val="center"/><w:spacing w:before="1200" w:after="600"/><w:outlineLvl w:val="0"/>', '<w:sz w:val="36"/>')}
${style('FirstParagraph', 'First Paragraph', '<w:jc w:val="both"/>', '')}
${style('BodyText', 'Body Text', '<w:jc w:val="both"/><w:ind w:firstLine="360"/>', '')}
${style('SceneBreak', 'Scene Break', '<w:jc w:val="center"/><w:spacing w:before="240" w:after="240"/>', '')}
</w:styles>`;
  return zip([
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>` },
    { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>${x(book.title)}</dc:title><dc:creator>${x(book.author)}</dc:creator>
<dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</dcterms:created>
</cp:coreProperties>` },
    { name: 'word/_rels/document.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>` },
    { name: 'word/document.xml', data: document },
    { name: 'word/styles.xml', data: styles },
  ]);
}
