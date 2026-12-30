'use strict';
/* The interface is written in English. With "language": "de" in package.json (or WB_LANG=de) it is shown in German. */
const DE = {
  // Header, menus
  'Show boards': 'Boards anzeigen', 'Undo (Ctrl+Z)': 'Rückgängig (Strg+Z)', 'Undo': 'Rückgängig', 'Redo (Ctrl+Y)': 'Wiederholen (Strg+Y)', 'Redo': 'Wiederholen',
  'Light / dark': 'Hell / Dunkel', 'Light or dark': 'Hell oder dunkel', 'Share': 'Weitergeben',
  'Drag a picture here': 'Zieh ein Bild hier rein', 'or paste a screenshot with Ctrl+V. Double-click to write a note.': 'oder füge einen Screenshot mit Strg+V ein. Doppelklick legt eine Notiz an.',
  'Drop to add': 'Loslassen zum Einfügen', 'Tools': 'Werkzeuge', 'Edit selection': 'Auswahl bearbeiten',
  'Smaller': 'Kleiner', 'Zoom out': 'Verkleinern', 'Go to 100 % (Ctrl+0)': 'Auf 100 % (Strg+0)', 'Bigger': 'Größer', 'Zoom in': 'Vergrößern', 'Show everything (Ctrl+1)': 'Alles zeigen (Strg+1)', 'Show everything': 'Alles zeigen',
  'Name of this board': 'Name dieses Boards', 'New board': 'Neues Board', 'My board': 'Mein Board', 'Delete board': 'Board löschen', 'Delete {}': '{} löschen', '1 item': '1 Element', '{} items': '{} Elemente',
  'Save as picture …': 'Als Bild speichern …', 'Copy as picture': 'Als Bild kopieren', 'Copy notes as text': 'Notizen als Text kopieren', 'If something is selected, only the selection is shared.': 'Ist etwas ausgewählt, wird nur die Auswahl weitergegeben.',
  // Tools and colors
  'Select': 'Auswahl', 'Note': 'Notiz', 'List': 'Liste', 'Number': 'Nummer', 'Arrow': 'Pfeil', 'Frame': 'Rahmen', 'Pen': 'Stift', 'Picture': 'Bild',
  'Neutral': 'Neutral', 'Yellow': 'Gelb', 'Red': 'Rot', 'Green': 'Grün', 'Blue': 'Blau', 'Purple': 'Violett',
  'Done': 'Erledigt', 'Not done': 'Wieder offen', 'Front': 'Vorne', 'Bring to front': 'Ganz nach vorne', 'Back': 'Hinten', 'Send to back': 'Ganz nach hinten', 'Duplicate': 'Duplizieren', 'Ctrl+D': 'Strg+D', 'Delete': 'Löschen', 'Del': 'Entf',
  // On the board
  'Note …': 'Notiz …', 'Text …': 'Text …', 'What should change?': 'Was ändern?', 'Title …': 'Titel …', 'Task …': 'Aufgabe …', 'Add item': 'Punkt hinzufügen', 'Keep writing here …': 'Hier weiterschreiben …', 'Take out': 'Herausnehmen', 'Picture missing': 'Bild fehlt', '(no text)': '(ohne Text)',
  // Messages
  'Saved': 'Gespeichert', 'Saving failed, trying again': 'Speichern fehlgeschlagen – neuer Versuch läuft', 'The current board could not be saved.': 'Das aktuelle Board konnte nicht gespeichert werden.',
  'This board cannot be opened.': 'Dieses Board lässt sich nicht öffnen.', 'The board could not be deleted.': 'Das Board konnte nicht gelöscht werden.',
  '“{}” is not a supported picture.': '„{}“ ist kein unterstütztes Bild.', '{} files are not supported pictures.': '{} Dateien sind keine unterstützten Bilder.', 'There is nothing here that can be pasted.': 'Hier ist nichts dabei, das sich einfügen lässt.',
  'Deleted. Ctrl+Z brings it back.': 'Gelöscht. Strg+Z holt es zurück.', '{} items deleted. Ctrl+Z brings them back.': '{} Elemente gelöscht. Strg+Z holt sie zurück.', 'Click and drag to draw.': 'Zum Zeichnen klicken und ziehen.',
  'The board is still empty.': 'Das Board ist noch leer.', 'There is no text here yet.': 'Hier steht noch kein Text.', 'Text copied.': 'Text kopiert.', 'Creating the picture …': 'Bild wird erstellt …', 'Picture copied.': 'Bild kopiert.',
  'The picture could not be copied.': 'Das Bild konnte nicht kopiert werden.', 'Picture saved.': 'Bild gespeichert.', 'The picture could not be created.': 'Das Bild konnte nicht erstellt werden.'
};
const german = wb.lang === 'de';
/* Text in the chosen language; each {} is replaced by the next value. */
function tr(s, ...values) {
  let out = german && DE[s] || s;
  for (const x of values) out = out.replace('{}', () => x);
  return out;
}
if (german) {
  document.documentElement.lang = 'de';
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) { const n = walk.currentNode, s = n.data.trim(); if (DE[s]) n.data = n.data.replace(s, () => DE[s]); }
  for (const a of ['title', 'aria-label']) for (const n of document.querySelectorAll(`[${a}]`)) n.setAttribute(a, tr(n.getAttribute(a)));
}
