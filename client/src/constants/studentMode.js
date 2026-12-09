// Student study mode helpers — Online vs Classroom (offline) students.
// Student.mode is 'Online' | 'Classroom' (schema default 'Online'); older or
// bulk-uploaded records may say "Offline" / "Class Room", so match loosely.
export const isClassroomStudent = (s) => /class|offline/i.test(String(s?.mode || ''));
export const isOnlineStudent = (s) => !isClassroomStudent(s);

export function countStudentsByMode(list = []) {
  let online = 0;
  let classroom = 0;
  (list || []).forEach((s) => {
    if (isClassroomStudent(s)) classroom += 1;
    else online += 1;
  });
  return { online, classroom };
}
