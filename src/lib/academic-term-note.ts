const heading = "Academic term alignment: ";
export const defaultAcademicTermNote = "Please align the license period with the school’s academic term.";

export function readAcademicTermNote(notes: string) {
  const section = /(?:^|\n\n)Academic term alignment: /.exec(notes);
  if (!section) return { otherNotes: notes, termNote: null };
  return {
    otherNotes: notes.slice(0, section.index),
    termNote: notes.slice(section.index + section[0].length),
  };
}

export function writeAcademicTermNote(otherNotes: string, termNote: string | null) {
  if (termNote === null) return otherNotes;
  return [otherNotes, heading + termNote.trim()].filter(Boolean).join("\n\n");
}
