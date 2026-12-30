// Gibt der Programmdatei Namen, Version und Symbol. Aufruf: node exe.mjs <resedit-Ordner> <exe> <ico> <version>
import fs from 'fs'; import path from 'path'; import { pathToFileURL } from 'url'; import { createRequire } from 'module';
const [, , dir, exe, ico, version] = process.argv;
const main = createRequire(path.join(dir, 'x.js')).resolve(dir);
const m = await import(pathToFileURL(main)), R = m.default?.NtExecutable ? m.default : m;
const pe = R.NtExecutable.from(fs.readFileSync(exe)), res = R.NtExecutableResource.from(pe);
const icons = R.Data.IconFile.from(fs.readFileSync(ico)), group = R.Resource.IconGroupEntry.fromEntries(res.entries)[0];
R.Resource.IconGroupEntry.replaceIconsForResource(res.entries, group.id, group.lang, icons.icons.map(i => i.data));
const vi = R.Resource.VersionInfo.fromEntries(res.entries)[0], [a, b, c] = version.split('.').map(Number);
vi.setFileVersion(a, b, c, 0); vi.setProductVersion(a, b, c, 0);
for (const l of vi.getAllLanguagesForStringValues()) vi.setStringValues(l, { FileDescription: 'Whiteboard', ProductName: 'Whiteboard', CompanyName: 'Unimotions', LegalCopyright: 'Unimotions', OriginalFilename: 'Whiteboard.exe', InternalName: 'Whiteboard' });
vi.outputToResourceEntries(res.entries); res.outputResource(pe); fs.writeFileSync(exe, Buffer.from(pe.generate()));
