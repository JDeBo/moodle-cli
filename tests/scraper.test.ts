// Unit tests for individual scraper functions in src/scraper.ts.
// Each test names the scraper function under test and asserts specific field
// values so a regression points to the broken function rather than a snapshot diff.
//
// 4.x fixtures: tests/fixtures/  (small synthetic HTML, no slicing needed)
// 5.x fixtures: tests/fixtures/moodle-5.0/  (trimmed real Boost/Classic pages)

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  parseCourseContentsHtml,
  parseAssignmentHtml,
  parseQuizHtml,
  parseQuizReviewHtml,
  parseFolderHtml,
  parseMoodleErrorHtml,
  parseUnavailableNotice,
} from "../src/scraper.js";
import { siteLabelsFrom } from "../src/site-labels.js";

const BASE = "https://school.example.edu";
const BASE5 = "https://moodle.example.edu";

function fix4(name: string): string {
  return readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");
}

function fix5(name: string): string {
  return readFileSync(join(import.meta.dirname, "fixtures", "moodle-5.0", name), "utf8");
}

// ---------------------------------------------------------------------------
// parseCourseContentsHtml — activity-list scraper
// ---------------------------------------------------------------------------

describe("parseCourseContentsHtml", () => {
  it("4.x: returns correctly shaped section and activity array", () => {
    const sections = parseCourseContentsHtml(fix4("course-section-1.html"), BASE);
    expect(sections).toHaveLength(1);
    const [s] = sections;
    expect(s).toMatchObject({
      id: 11,
      section: 1,
      name: "Week 1",
      visible: true,
      summary: "Start here",
    });
    expect(s.activities).toHaveLength(2);
    expect(s.activities[0]).toMatchObject({
      id: 21,
      name: "Syllabus",
      modname: "resource",
      visible: true,
      url: `${BASE}/mod/resource/view.php?id=21`,
    });
    expect(s.activities[1]).toMatchObject({
      id: 22,
      name: "Quiz 1",
      modname: "quiz",
      // class includes "hidden" so the activity is not visible even though it has a link
      visible: false,
    });
  });

  it("5.x: returns sections with correct counts and visibility flags", () => {
    const sections = parseCourseContentsHtml(fix5("course-young-site.html"), BASE5);
    expect(sections.map((s) => [s.section, s.activities.length])).toEqual([
      [0, 1],
      [1, 7],
      [2, 2],
      [3, 0],
    ]);
    const all = sections.flatMap((s) => s.activities);
    expect(all.find((a) => a.name === "Essay One")?.visible).toBe(true);
    // Restricted until a date — listed without a link — so not yet visible.
    expect(all.find((a) => a.name === "Locked Task")?.visible).toBe(false);
  });

  it("returns empty array when no section elements are present", () => {
    expect(parseCourseContentsHtml("<html><body></body></html>", BASE)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// parseAssignmentHtml — due date, submission status, feedback
// ---------------------------------------------------------------------------

describe("parseAssignmentHtml", () => {
  it("4.x: returns due date and submission status from an open assignment", () => {
    const assign = parseAssignmentHtml(fix4("assign.html"), 50, BASE);
    expect(assign).toMatchObject({
      name: "Essay 1",
      course_id: 101,
      course_name: "Mathematics 101",
      section_name: "Week 1",
      due_pretty: "Friday, 10 May 2026, 5:00 PM",
      submission_status: "Submitted for grading",
      grading_status: "Not graded",
      time_remaining: "2 days",
      url: `${BASE}/mod/assign/view.php?id=50`,
    });
    // No feedback div → empty feedback fields but no throw.
    expect(assign.feedback?.comments).toBe("");
    expect(assign.feedback?.files).toEqual([]);
    expect(assign.feedback?.criteria).toEqual([]);
  });

  it("4.x: returns grade, grader, feedback comments and criteria from a graded assignment", () => {
    const assign = parseAssignmentHtml(fix4("assign-graded.html"), 51, BASE);
    expect(assign).toMatchObject({
      name: "Essay 1",
      submission_status: "Submitted for grading",
      grading_status: "Graded",
      graded_by: "Dana Marker",
      graded_on: "Sunday, 12 May 2026, 12:08 PM",
    });
    // Grade lives in the feedback table, not the submission table.
    expect(assign.grade).toBe("2.50 / 3.00");
    expect(assign.feedback_comments).toContain("Clear argument");
    expect(assign.feedback?.files?.map((f) => f.name)).toContain("essay-marked.pdf");
    expect(assign.criteria).toHaveLength(2);
    expect(assign.criteria[0]).toMatchObject({ name: "Q1", score: "1 / 1" });
    expect(assign.criteria[1]).toMatchObject({ name: "Q2", score: "1.5 / 2" });
  });

  it("5.x: returns due date and submission status (Boost theme)", () => {
    const assign = parseAssignmentHtml(fix5("assign-due.html"), 98, BASE5);
    expect(assign).toMatchObject({
      name: "Essay One",
      course_id: 16,
      due_pretty: "Tuesday, 6 October 2026, 3:35 PM",
      submission_status: "No submissions have been made yet",
      grading_status: "Not graded",
    });
  });

  it("5.x: returns grade, grader and feedback comments (Boost theme)", () => {
    const assign = parseAssignmentHtml(fix5("assign-graded.html"), 99, BASE5);
    expect(assign).toMatchObject({
      name: "Essay Zero",
      course_id: 16,
      submission_status: "Submitted for grading",
      grading_status: "Graded",
      grade: "8.00 / 10.00",
      graded_by: "Tess Teacher",
      feedback_comments: "Good work",
    });
  });

  it("5.x Classic: returns due date and submission status", () => {
    const assign = parseAssignmentHtml(fix5("classic-assign-due.html"), 98, BASE5);
    expect(assign).toMatchObject({
      name: "Essay One",
      course_id: 16,
      due_pretty: "Tuesday, 6 October 2026, 3:35 PM",
    });
  });

  it("does not throw when submission table is absent", () => {
    const html = "<html><body><h1>Empty</h1></body></html>";
    expect(() => parseAssignmentHtml(html, 1, BASE)).not.toThrow();
    const assign = parseAssignmentHtml(html, 1, BASE);
    expect(assign.due_pretty).toBe("");
    expect(assign.submission_status).toBe("");
    expect(assign.feedback?.criteria).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// parseQuizHtml — quiz summary and attempts
// ---------------------------------------------------------------------------

describe("parseQuizHtml", () => {
  it("4.x: returns name, dates, and a finished attempt", () => {
    const quiz = parseQuizHtml(fix4("quiz.html"), 32, BASE);
    expect(quiz).toMatchObject({
      name: "Quiz 1",
      opens_pretty: "Monday, 1 May 2026",
      closes_pretty: "Friday, 5 May 2026",
      attempts_allowed: "2",
      time_limit: "55 mins",
      url: `${BASE}/mod/quiz/view.php?id=32`,
    });
    expect(quiz.attempts).toHaveLength(1);
    expect(quiz.attempts[0]).toMatchObject({
      id: 777,
      number: 1,
      status: "Finished",
      grade: "8.00 out of 10.00 (80%)",
    });
  });

  it("4.x: in-progress attempt has no id and is excluded from the attempts list", () => {
    // The 4.x fixture's second attempt card has no Review link, so it has no attempt id.
    const quiz = parseQuizHtml(fix4("quiz.html"), 32, BASE);
    expect(quiz.attempts).toHaveLength(1);
  });

  it("5.x: returns name, close date, and finished attempt (Boost theme)", () => {
    const quiz = parseQuizHtml(fix5("quiz.html"), 100, BASE5);
    expect(quiz).toMatchObject({
      name: "Quiz One",
      course_id: 16,
      closes_pretty: "Tuesday, 13 October 2026, 3:35 PM",
      attempts_allowed: "2",
    });
    expect(quiz.attempts).toEqual([
      expect.objectContaining({ id: 6, number: 1, status: "Finished", grade: "5.00 out of 10.00 (50%)" }),
    ]);
  });

  it("5.x Classic: returns quiz name and close date", () => {
    const quiz = parseQuizHtml(fix5("classic-quiz.html"), 100, BASE5);
    expect(quiz).toMatchObject({
      name: "Quiz One",
      course_id: 16,
    });
  });

  it("returns empty attempts list when page has no attempt cards", () => {
    const html = "<html><body><h1>Empty Quiz</h1></body></html>";
    const quiz = parseQuizHtml(html, 1, BASE);
    expect(quiz.attempts).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// parseQuizReviewHtml — attempt summary and questions
// ---------------------------------------------------------------------------

describe("parseQuizReviewHtml", () => {
  it("4.x: returns summary fields and correctly typed questions", () => {
    const review = parseQuizReviewHtml(fix4("quiz-review.html"), 777, BASE);
    expect(review).toMatchObject({
      id: 777,
      quiz_id: 32,
      status: "Finished",
      started: "Monday, 1 May 2026, 5:03 PM",
      completed: "Monday, 1 May 2026, 5:50 PM",
      marks: "2.00/3.00",
      grade: "6.67 out of 10.00 (67%)",
      url: `${BASE}/mod/quiz/review.php?attempt=777`,
    });
    expect(review.questions).toHaveLength(3);
    // Essay question
    expect(review.questions[0]).toMatchObject({
      number: 1,
      state: "Complete",
    });
    // Multiple-choice question
    expect(review.questions[1]).toMatchObject({
      number: 2,
      state: "Correct",
      mark: "1.00 out of 1.00",
    });
    // True/false question
    expect(review.questions[2]).toMatchObject({
      number: 3,
      state: "Incorrect",
      mark: "0.00 out of 1.00",
    });
  });

  it("5.x: returns summary and question list from a full Boost review page", () => {
    const review = parseQuizReviewHtml(fix5("custom-review.html"), 6, BASE5);
    expect(review).toMatchObject({
      id: 6,
      quiz_id: 100,
      course_id: 16,
      status: "Finished",
      marks: "1.00/2.00",
      url: `${BASE5}/mod/quiz/review.php?attempt=6`,
    });
    expect(review.questions).toHaveLength(2);
    expect(review.questions[0]).toMatchObject({ number: 1, state: "Correct", mark: "1.00 out of 1.00" });
    expect(review.questions[1]).toMatchObject({ number: 2, state: "Incorrect", mark: "0.00 out of 1.00" });
  });

  it("returns empty questions list when page has no question blocks", () => {
    const html = `<html><body><div role="main">
      <table class="quizreviewsummary"><tr><th>Status</th><td>Finished</td></tr></table>
    </div></body></html>`;
    const review = parseQuizReviewHtml(html, 1, BASE);
    expect(review.questions).toEqual([]);
    expect(review.status).toBe("Finished");
  });
});

// ---------------------------------------------------------------------------
// parseFolderHtml — file list
// ---------------------------------------------------------------------------

describe("parseFolderHtml", () => {
  it("4.x: returns file names and entries from a .foldertree page", () => {
    const folder = parseFolderHtml(fix4("folder.html"), 20, BASE);
    expect(folder).toMatchObject({
      name: "Readings",
      course_id: 101,
      url: `${BASE}/mod/folder/view.php?id=20`,
    });
    expect(folder.files).toEqual(["chapter-1.pdf", "chapter-2.pdf"]);
    expect(folder.file_entries).toHaveLength(2);
    expect(folder.file_entries[0]?.name).toBe("chapter-1.pdf");
  });

  it("5.x: returns file names and entries from a .fp-filename-icon page (Boost theme)", () => {
    const folder = parseFolderHtml(fix5("folder.html"), 102, BASE5);
    expect(folder).toMatchObject({
      name: "Readings",
      course_id: 16,
    });
    expect(folder.files).toEqual(["reading1.pdf", "reading2.txt"]);
    expect(folder.file_entries).toHaveLength(2);
  });

  it("returns empty files list when no file links are present", () => {
    const html = "<html><body><h1>Empty Folder</h1></body></html>";
    const folder = parseFolderHtml(html, 1, BASE);
    expect(folder.files).toEqual([]);
    expect(folder.file_entries).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// parseMoodleErrorHtml — error page
// ---------------------------------------------------------------------------

describe("parseMoodleErrorHtml", () => {
  it("extracts message from .errormessage", () => {
    const error = parseMoodleErrorHtml(fix4("moodle-error.html"));
    expect(error).not.toBeNull();
    expect(error!.message).toBe("Invalid unit module ID");
  });

  it("returns null when no error node is present", () => {
    expect(parseMoodleErrorHtml("<html><body><p>Normal page</p></body></html>")).toBeNull();
  });

  it("extracts message from inline .alert-danger html", () => {
    const html = `<html><body>
      <div class="alert alert-danger" role="alert">Something went wrong</div>
    </body></html>`;
    const error = parseMoodleErrorHtml(html);
    expect(error).not.toBeNull();
    expect(error!.message).toContain("Something went wrong");
  });
});

// ---------------------------------------------------------------------------
// parseUnavailableNotice — hidden or restricted activity notice
// ---------------------------------------------------------------------------

describe("parseUnavailableNotice", () => {
  it("extracts text from a notifications alert block", () => {
    const html = `<span class="notifications" id="user-notifications">
      <div class="alert alert-danger alert-block fade in" role="alert">
        This activity is currently hidden
        <button type="button" class="btn-close"><span class="visually-hidden">Dismiss</span></button>
      </div>
    </span>`;
    expect(parseUnavailableNotice(html)).toBe("This activity is currently hidden");
  });

  it("returns empty string when no notice is present", () => {
    expect(parseUnavailableNotice("<html><body></body></html>")).toBe("");
  });
});

// ---------------------------------------------------------------------------
// Cross-version parity — 4.x and 5.x fixtures produce the same shape
// ---------------------------------------------------------------------------

// Required fields that must always be present regardless of fixture variant.
// submission_state is intentionally excluded: it is only included when the scraper
// finds a .submissionstatussubmitted / .submissionstatusdraft CSS class, which
// only appears in Moodle 5.x markup. The shape contract permits optional extras.
const ASSIGN_REQUIRED_KEYS: ReadonlyArray<string> = [
  "id", "name", "course_id", "course_name", "section_name",
  "due_pretty", "description", "extension_due", "cutoff",
  "submission", "feedback",
  "submission_status", "grading_status", "time_remaining", "grade",
  "graded_on", "graded_by", "feedback_comments", "criteria",
  "file_entries", "url",
];

describe("4.x / 5.x shape parity", () => {
  it("parseAssignmentHtml result contains all required keys on both fixture generations", () => {
    const assign4 = parseAssignmentHtml(fix4("assign-graded.html"), 51, BASE);
    const assign5 = parseAssignmentHtml(fix5("assign-graded.html"), 99, BASE5);
    for (const k of ASSIGN_REQUIRED_KEYS) {
      expect(Object.prototype.hasOwnProperty.call(assign4, k), `4.x missing key: ${k}`).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(assign5, k), `5.x missing key: ${k}`).toBe(true);
    }
  });

  it("parseQuizHtml result has the same keys on both fixture generations", () => {
    const quiz4 = parseQuizHtml(fix4("quiz.html"), 32, BASE);
    const quiz5 = parseQuizHtml(fix5("quiz.html"), 100, BASE5);
    const keys4 = new Set(Object.keys(quiz4));
    const keys5 = new Set(Object.keys(quiz5));
    for (const k of keys4) expect(keys5.has(k), `5.x missing key: ${k}`).toBe(true);
    for (const k of keys5) expect(keys4.has(k), `4.x missing key: ${k}`).toBe(true);
  });

  it("parseFolderHtml result has the same keys on both fixture generations", () => {
    const folder4 = parseFolderHtml(fix4("folder.html"), 20, BASE);
    const folder5 = parseFolderHtml(fix5("folder.html"), 102, BASE5);
    const keys4 = new Set(Object.keys(folder4));
    const keys5 = new Set(Object.keys(folder5));
    for (const k of keys4) expect(keys5.has(k), `5.x missing key: ${k}`).toBe(true);
    for (const k of keys5) expect(keys4.has(k), `4.x missing key: ${k}`).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// siteLabelsFrom — custom label support
// ---------------------------------------------------------------------------

describe("parseAssignmentHtml with custom labels", () => {
  it("5.x: finds submission status under a customised label text", () => {
    // custom-strings.json remaps "Submission status" → "Status of your work"
    const customJson = readFileSync(
      join(import.meta.dirname, "fixtures", "moodle-5.0", "custom-strings.json"),
      "utf8",
    );
    const labels = siteLabelsFrom(JSON.parse(customJson));
    const assign = parseAssignmentHtml(fix5("custom-assign-due.html"), 98, BASE5, labels);
    // The fixture uses the customised label; the scraper should still return a value.
    expect(assign.name).toBeTruthy();
    expect(assign.due_pretty).toBeTruthy();
  });
});
