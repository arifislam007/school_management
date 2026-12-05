# Setting up a school, step by step

This guide takes a new school from the first login to published exam results. Follow the steps
in order: each one needs the steps before it. Menu names are shown like **Menu › Page › Tab**.

```mermaid
flowchart LR
    A[1. First login] --> B[2. Institute profile]
    B --> C[3. Users and roles]
    C --> D[4. Academic setup]
    D --> E[5. Students]
    E --> F[6. Teacher assignments]
    F --> G[7. Routine]
    G --> H[8. Attendance]
    H --> I[9. SMS]
    I --> J[10. Exams]
    J --> K[11. Results]
```

---

## 1. First login

1. Open the site: `http://<server address>:8005` (for example `http://192.168.0.97:8005`).
2. Log in as **superadmin** with the password from the `.env` file (`SEED_ADMIN_PASSWORD`).
3. The app asks for a new password. Choose a strong one and keep it safe.

> The language switch (বাংলা / English) is at the top right of every page.

---

## 2. Institute profile

**Users & Roles › Institute Profile**

1. Enter the school's name in English and Bangla, EIIN, institute code, address, phone, email
   and website.
2. Upload the **logo** (PNG, JPG or WEBP, up to 1 MB). It appears on the login page and, later,
   on printed documents.
3. Press **Save**.

---

## 3. Users and roles

### Roles (optional)

**Users & Roles › Roles & Permissions** already has these roles:

| Role | Can do |
|---|---|
| SuperAdmin | Everything (cannot be limited) |
| Admin | Everything except data migration |
| ClassTeacher | Attendance and marks for their own sections, students, routine, notices |
| SubjectTeacher | Marks for their own subjects, students, routine, notices |
| Accountant | Students, admission list and reports, SMS logs |

To change what a role can do, open it and tick or untick the boxes in the menu × action grid.

### Users

**Users & Roles › Users › Add user**

1. Enter the full name, username, mobile and designation.
2. **User type:** Teacher for teachers, Staff for office staff, Admin for administrators.
3. **Roles:** for example ClassTeacher, SubjectTeacher, or both.
4. Set an **initial password**. The user must change it at their first login.

Create all teachers now: step 6 needs them.

---

## 4. Academic setup

**Academic Setup** has one tab for each list. Fill them **from left to right**.

> **A new install is already filled in:** years 2022–2026 (2026 current), Morning and Day shifts,
> 3 groups, 3 student categories, Class 1–9 with sections A and B, the usual subjects for each class,
> and 7 exams for 2026 (Half Yearly and Yearly with marks set to CQ 70 + MCQ 30). Check each tab and
> change, add or delete what does not match your school. There are no students: add them in step 5.

| Tab | What to enter | Example |
|---|---|---|
| **Academic Years** | Name, start and end date. Tick **Current year** on the running year (only one can be current). | `2026`, 01 Jan 2026 – 31 Dec 2026, current |
| **Classes** | Name, Bangla name, **class number** (1–12, used for ordering and student IDs). Tick **Uses groups** for classes split into Science / Business / Humanities. | `Class 9`, `নবম শ্রেণি`, 9, uses groups |
| **Shifts** | Morning, Day, … | `Morning` |
| **Sections** | Class, shift, name, capacity | Class 9, Morning, `A`, 40 |
| **Groups** | Science, Business Studies, Humanities | `Science` |
| **Student Categories** (optional) | Freedom fighter quota, stipend, … | `Stipend` |
| **Subjects** | Class, name, **code**, **type**, group (for group subjects), serial | see below |
| **Teacher Assignments** | Done in step 6, after the students. | |

### Subjects: get these right before exams

- Add subjects **for each class separately**. The exam setup only shows the subjects of the class
  you choose.
- **Type:**
  - **Compulsory:** every student takes it.
  - **Elective:** a group subject. Set its **Group** (for example Physics → Science).
  - **Optional (4th):** the 4th subject. Also tick **Can be 4th subject**.
- **Code:** use the board code if you have one (for example `101` Bangla 1st paper). Codes are used
  in Excel imports.

> **Bangla class names:** fill in **Name (Bangla)** for classes, sections and groups. The Bangla
> version of the app (including the dashboard chart) uses them.

---

## 5. Students

There are three ways to add students. Use whichever suits you.

**A. A few students: Students › Registration**

1. Choose the year, class, section (and group / category if needed).
2. Fill one row per student: name, roll, mobile, father's and mother's name, religion, gender.
3. Student ID: **Automatic** (year + class + number, for example `2606001`) or **Custom**.
4. Press **Register students**. If a row has a problem, the reason is shown under the box and in
   the red box at the top. Nothing is saved until every row is correct.

**B. Many students: Students › Excel Registration**

1. Choose the section, press **Download template**, fill it in Excel, and upload it.
2. Check the preview (every row is checked), then press **Register**.

**C. From the old system: Data Migration**

Import from Sheba Shikkha exports, one list at a time, in the order the wizard shows.

After registering, open a student from **Students › Student List** to add the photo, date of
birth, addresses and guardian details.

### Student ID cards

**Students › Student List › ID cards**

1. Filter the list to a class or section. To print only some students, tick them in the list
   (the button then shows how many, e.g. **ID cards (3)**).
2. Choose a **design**: Classic and Minimal are landscape (10 cards per A4 page), Modern and
   Elegant are portrait (9 per page). Minimal uses the least ink.
3. Choose a **colour**, the **language**, and whether to print the **back side**. **Valid until**
   is the end of the academic year unless you pick a date.
4. **Preview one card** opens the first student's card. **Make cards** builds the PDF in the
   background; open it from **My downloads**. At most 400 cards at a time.

For one student, open the student and press **ID card**.

The cards use the school logo and name from **Institute Profile**, the student's photo, and the
head teacher's signature (upload it in Institute Profile). The back side has the guardian's mobile,
blood group, date of birth, address and the school's contact details: fill these in first.

**Printing:** A4 at **100% / actual size** (not "fit to page"), then cut along the dotted lines.
With the back side on, each front page is followed by its back page: print double-sided and
**flip on the long edge**, so each back lands behind its own card.

> **No sample students on the server:** the Docker install comes with years, classes, sections,
> groups, subjects and exams ready to edit, but no students. Every student you see is real.

---

## 6. Teacher assignments

**Academic Setup › Teacher Assignments › Add**

| Field | Meaning |
|---|---|
| Academic year | The current year |
| Teacher | The teacher's user account (step 3) |
| Section | The section they teach |
| Subject | For a subject teacher: the subject. Not needed for a class-teacher row. |
| Class teacher | Tick for the section's class teacher (one per section) |

If the class teacher also teaches a subject in that section, add a **second row** for that subject.

- A **class teacher** takes attendance for the section and can enter marks for **all** its subjects.
- A **subject teacher** enters marks only for **their** subject in that section.

Add one row for each teacher × section (× subject).

---

## 7. Routine

**Routine**

1. **Periods** tab: add the periods of the day (name, start, end, shift). Mark breaks as **Break**.
2. **Class routine** tab: choose year and section, then pick a subject and teacher for each day and
   period. Press **Check clashes**: a teacher can't be in two places at once. Then **Save routine**.
3. **Teacher routine** tab: shows each teacher's week, for checking.

---

## 8. Attendance

### Settings (once)

**Student Attendance › Settings**

1. **School times:** in time, **late after** and out time for each shift.
2. **Holidays:** add the government and school holidays for the year. Attendance can't be taken
   on a holiday.
3. **Devices** and **Card / fingerprint mapping** (only if you use an attendance machine): add the
   device, copy its key into the device, and link each card or finger number to a student.

### Every day

**Student Attendance › Take Attendance**

1. Choose the section and date, then press **Load**. Everyone starts as **Present**.
2. Mark **Absent**, **Late** or **Leave**, then **Save attendance**.
3. Reports: **Student Attendance › Reports** (daily, monthly, section summary, Excel export).

---

## 9. SMS

**SMS › SMS Settings**

1. **Gateway:** choose the provider (SSL Wireless or BulkSMSBD), enter the sender ID and API
   credentials, and tick **Sending enabled**. Use **Test mode** to try things out without sending.
2. **Balance & purchases:** request SMS credit. A **SuperAdmin** approves the request, and then
   the balance is available.
3. **Automatic SMS:** switch on the messages you want and edit their text: student absent, student
   late, new registration, result published, admission fee paid.
4. **Templates** (optional): saved message texts for **SMS › Send SMS**.

---

## 10. Exams

Exams have **four steps** and each needs the one before it. Most problems come from skipping one.

```mermaid
flowchart LR
    S1[10.1 Grade scale and<br/>part codes] --> S2[10.2 Create the exam]
    S2 --> S3[10.3 Configure each class:<br/>subjects and marks]
    S3 --> S4[10.4 4th subject<br/>if the class has one]
    S4 --> S5[10.5 Mark entry]
    S5 --> S6[11. Process and publish]
```

### 10.1 Grade scale and part codes (already done, check once)

**Exam › Exams & Settings**

- **Grade scale** tab: the Bangladesh scale is already there. Change it only if your school uses
  another one.

  | From % | To % | Grade | GP |
  |---|---|---|---|
  | 80 | 100 | A+ | 5.00 |
  | 70 | 79.99 | A | 4.00 |
  | 60 | 69.99 | A- | 3.50 |
  | 50 | 59.99 | B | 3.00 |
  | 40 | 49.99 | C | 2.00 |
  | 33 | 39.99 | D | 1.00 |
  | 0 | 32.99 | F | 0.00 |

  Rules: the lowest range starts at 0, the highest reaches 100, ranges don't overlap, and one
  range has GP 0 (fail).
- **Short codes** tab: the mark parts. **CQ** (creative / written), **MCQ** and **PR** (practical)
  are already there. Add more only if needed (for example `ORAL`).

### 10.2 Create the exam

**Exam › Exams & Settings › Exams › Add**

| Field | Example |
|---|---|
| Name / Name (Bangla) | `Half Yearly` / `অর্ধবার্ষিক পরীক্ষা` |
| Type | Tutorial, Half Yearly, Yearly, **Grand Final** or Other |
| Serial | Order in lists: 1, 2, 3 … |
| Start / End | Exam dates (optional) |

The year selector at the top left must show the right year **before** you press Add.

> **Grand Final** is the combined result of other exams (for example 40% Half Yearly + 60% Yearly).
> It has no subjects or marks of its own. You only set its **weights** (see 10.3).

### 10.3 Configure each class (the step most people miss)

**Exam › Configuration**

1. At the top choose: **year → exam → class**.
2. The **Parts** tab now lists that class's subjects. For **every subject in this exam**:
   - tick **Include**. It is pre-filled with CQ 70 (pass 23) + MCQ 30 (pass 10).
   - adjust the parts. Each part row has four boxes:

     | Part | Total | Pass mark | Counts % |
     |---|---|---|---|
     | `CQ` | 70 | 23 | 100 |
     | `MCQ` | 30 | 10 | 100 |

     - **Pass mark** can't be above **Total**.
     - **Counts %** is how much of the part counts; keep it at **100** unless the school scales a part.
     - Use **Add part** for a practical (for example `PR` 25 / pass 8) and the red bin to remove a part.
     - A subject without MCQ: delete the MCQ row and set CQ to 100 / 33.
3. Press **Save**. Nothing is stored until you do.
4. **Copy to classes** copies the same setup to other classes with the same subjects (for example
   Class 1 → Classes 2–5). Check each copied class.
5. Optional tabs:
   - **Exam routine:** date and time of each subject.
   - **Admit card:** write the instructions printed on every card, then **print admit cards**:
     choose a section (or none for the whole class), optionally one student, and the language.
     A class or section PDF goes to **My downloads** (two cards per A4 page, with a cut line); one
     student opens straight away. Each card shows the student's photo and details and the exam
     routine for their subjects: only their own group's subjects and their chosen 4th subject.
     Fill in the **Exam routine** tab first, or the cards list the subjects without dates.

**For a Grand Final:** choose the Grand Final exam. A **Grand Final weights** tab appears. Add each
exam with its percent (for example Half Yearly 40, Yearly 60). They must add up to **100%**.

> **Worked example: 1st Tutorial for Class 6**
> Configuration › 2026 › 1st Tutorial › Class 6 → tick Include on all 10 subjects → for a
> 50-mark tutorial set CQ 35/12 and MCQ 15/5 → **Save** → **Copy to classes** → Classes 7, 8 → OK.

### 10.4 4th subject (classes that have one)

**Exam › 4th Subject**

1. Choose the year and section.
2. For each student choose the 4th subject. Only subjects ticked **Can be 4th subject** are
   offered, and only those of the student's class and group.
3. Save. For many students, **Import Excel** with the columns `Student ID` and `Subject Code`.

### 10.5 Mark entry

**Exam › Mark Entry** (teachers do this)

1. Choose **year → exam → class → section → subject**.
2. Enter each part's mark. A mark above the part total turns red and can't be saved. Tick
   **Absent** for absent students.
3. **Save marks**. Marks can be changed later; after any change, press **Process results** again
   (step 11) so the results use the new marks.

Teachers only see what they are assigned to (step 6). If a teacher sees no subject, check their
teacher assignment.

---

## 11. Results

**Exam › Results & Reports**

1. Choose **year → exam → class**, then press **Process results**. The app calculates totals, grades,
   GPA and merit positions:
   - a subject is passed only if **every part** reaches its pass mark;
   - failing any compulsory subject gives **GPA 0.00 (F)**;
   - the 4th subject adds its GP above 2.00, and GPA is capped at 5.00;
   - merit order: passed students first, then GPA, then total marks, then roll.
2. Check the result list and the **Missing marks** report. Missing marks count as failed, so fix
   them and process again.
3. Reports: result list, merit list, failed list, result at a glance, grading summary, subject
   grading, pass / fail summary, tabulation sheet, mark sheet per student, plus **Export Excel**.
4. **PDF (result cards and tabulation sheets).** The **Results** tab has a PDF bar:
   - choose **Result cards** or **Tabulation sheet**, and the language (**English** / **বাংলা**);
   - leave the student box empty for the **whole class**, or for the **section** chosen at the top;
     that PDF is built in the background and appears in **My downloads**;
   - pick **one student** to open their PDF straight away. Clicking a student also opens their
     mark sheet, with a **Result card PDF** button.

   Result cards are one A4 page per student: school logo and name, student details, marks by part,
   grade, GP, GPA, positions in section and class, attendance and signature lines. Tabulation sheets
   are landscape (Legal size when there are more than 10 subjects). PDFs of results that are not
   published yet carry a **DRAFT** watermark.
5. Switch on **Published** when final. With *Result published* switched on in SMS settings,
   guardians get the result SMS.

For a **Grand Final**, process each source exam (for example Half Yearly and Yearly) **first**, then
process the Grand Final.

**Exam › Special Exams** is for class tests outside the main exams: create the exam with its
full and pass mark, enter marks, and see the results there.

---

## 12. Other modules

| Module | Where | Notes |
|---|---|---|
| Notices | **Notice** | Write a notice, choose who sees it (everyone, classes or staff) and optionally attach a PDF. Published notices for everyone appear on the public notice board `/bn/notices`. |
| Online admission | **Online Admission › Circulars** | Create a circular with classes, fee and dates. Applicants use `/bn/admission`. Approve to make them students. |
| Promotion | **Students › Promotion** | At year end: move students to the next class and year. Rolls are kept, numbered in order, set from Excel, or set by merit from an exam. |
| Audit log | **Users & Roles › Audit Log** | Who changed what and when, plus logins and failed logins. |
| My downloads | Download icon at the top | Excel exports appear here when ready. |

---

## Troubleshooting

| You see | Why | Fix |
|---|---|---|
| Configuration page shows no subjects | No class chosen, or the class has no subjects | Choose the class; add its subjects in **Academic Setup › Subjects** |
| Exam list is empty | Wrong year selected, or no exam yet | Pick the right year; create the exam in **Exams & Settings** |
| "Pass mark is above the total" | A pass mark is larger than its total | Lower the pass mark |
| "Add at least one part (e.g. CQ)" | A subject is included without any part | Add a part or untick the subject |
| "A part is listed twice in a subject" | Two rows use the same code (e.g. two CQ) | Change or delete one row |
| "Some subjects or parts you removed already have marks" | Marks exist for what you removed | Delete those marks in Mark Entry first |
| "This subject is not set up for this exam. Configure it first." | Mark entry before configuration | Do step 10.3 for that class and subject, then **Save** |
| Teacher sees no subject in Mark Entry | No teacher assignment | Step 6 |
| "Choose subjects marked 'can be 4th subject'" | The subject isn't marked as a 4th subject | Tick **Can be 4th subject** on it in Academic Setup |
| "No subjects are configured for this class in this exam" | Processing before configuration | Step 10.3 |
| "Set the Grand Final weights first" | No weights for the Grand Final | Configuration › Grand Final › weights (total 100%) |
| "Process these exams for this class first: …" | Grand Final before its source exams | Process the listed exams first |
| "Weights must add up to 100%" | The percents don't add up to 100 | Fix the numbers (the tag turns green at 100%) |
| "Process the results for this class before publishing" | Publishing before processing | Press **Process results** first |
| Can't take attendance: "Holiday: …" | The date is a holiday | Choose another date or remove the holiday |
| Roll "already taken in this section" | Another student has that roll | Use a free roll |

---

## Checklist

- [ ] New superadmin password set
- [ ] Institute profile and logo
- [ ] Teacher and staff users with roles
- [ ] Academic year (current), classes with Bangla names, shifts, sections, groups
- [ ] Subjects for **every** class, with types and 4th-subject flags
- [ ] Students registered, with photos (needed for ID cards)
- [ ] Teacher assignments (class teachers + subject teachers)
- [ ] Periods and class routines
- [ ] School times and holidays
- [ ] SMS gateway, balance and automatic SMS
- [ ] Grade scale checked
- [ ] Exams created and **configured for every class** (Save pressed)
- [ ] 4th subjects chosen
- [ ] Marks entered, results processed and published
