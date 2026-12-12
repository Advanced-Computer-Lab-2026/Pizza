# W2026 presentation data

Use the existing Omar Sameh, Dr. Sarah Smith and Coordinator logins in [TEST_CREDENTIALS.md](../TEST_CREDENTIALS.md). The demo uses the portal’s course catalogue and test accounts. Its registrations and consultation records are presentation examples.

## Advising and AI draft

Sign in as Dr. Sarah Smith. Open **Advising students**, search for Omar Sameh (`64-11818`), and open his draft schedule. The saved starting draft uses Group 1. Each component offers three groups, and German 3 has two weekly meetings per group.

| Code | Course | Credits | Components |
| --- | --- | ---: | --- |
| MATH501 | Mathematics V (Discrete Math) | 4 | Lecture, tutorial |
| DMET501 | Introduction to Media Engineering | 4 | Lecture, lab |
| CSEN503 | Introduction to Communication Networks | 4 | Lecture, lab |
| CSEN605 | Digital System Design | 4 | Lecture, lab |
| DE303 | German 3 | 4 | Lecture |
| SM101 | Scientific Methods | 2 | Lecture |

Omar’s draft totals 22 credits under his 23-credit probation limit. His saved priorities rank a free Thursday first, followed by avoiding 08:00 classes, preferring classes between 10:00 and 14:00, avoiding late classes, and preferring Group 2. As Omar, open **Scheduling preferences** to show or change them. As Sarah, choose **Generate AI draft** and compare the proposed groups. A refinement to try is “Keep all six courses and leave Thursday free.”

## Appointments with Omar

Open **Advisor appointments** as Omar to show the schedule review booked for December 14, 2026 at 12:30 Cairo time and test a new booking, rescheduling or cancellation. As Sarah, open **Appointments → Agenda** to see Omar’s appointments and prepare for the meeting. Use **My availability** on that page to manage bookable times. Omar’s **Consultation history** has the published summary from the completed review on December 7. A cancelled booking provides a separate history example.

## Examination timetables

Sign in as Coordinator and open **Exam preparation**. Select the W2026 Final, January 1–15, 2027. It has ten required exams. The six courses above join `CSEN301`, `CSEN703`, `ELCT301` and `MATH103`. The period’s two existing exemptions still apply. The demo has 33 confirmed course registrations across 11 students, with shared enrollments for 19 pairs of courses.

Three candidates are saved for comparison. Each covers all ten exams with zero student clashes. To repeat generation, open **Scheduling priorities**, enter “Allow more preparation time between exams for students taking several courses and avoid two exams on the same day where possible,” and choose **Generate timetables**. Compare the options by average preparation time and number of exam days. The earlier published timetable remains a saved revision. Select a new candidate to review the ten-course timetable before publishing.

## Restore the demo

The fixture is saved in [seed-presentation-data.js](../server/scripts/seed-presentation-data.js). Running it from the repository root uses the database in `server/.env`. A standard rerun fills in missing fixture records and keeps existing draft edits, appointment history and exam revisions.

```powershell
node server/scripts/seed-presentation-data.js
node server/scripts/seed-presentation-data.js --restore-draft --refresh-appointment
```

The second command restores Omar’s six-course Group 1 draft and preferences. It adds a fresh booking when Omar has no upcoming appointment and keeps the prior records in history. If the draft has been processed, reopen it through the portal first. The advising workflow uses the current term and its December 20, 2026 advising deadline. In Exam preparation, generate a new set of candidates whenever you want to repeat the exam demo.
