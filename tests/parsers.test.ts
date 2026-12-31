import { describe, expect, it } from "vitest";
import {
  asArray,
  asRecord,
  booleanValue,
  flattenActivities,
  normalizeGradeType,
  numberValue,
  parseActivity,
  parseAlertNotification,
  parseAlertSummary,
  parseCourse,
  parseCourseContents,
  parseCourseFormatState,
  parseCourses,
  parseForumDiscussion,
  parseForumPost,
  parseForumPostAuthor,
  parseGradeItem,
  parseSection,
  parseTodoItem,
  parseTodoItems,
  parseUserInfo,
  stringValue,
} from "../src/parsers.js";

// --- primitive helpers ---

describe("asRecord", () => {
  it("returns the object unchanged", () => {
    expect(asRecord({ a: 1 })).toEqual({ a: 1 });
  });
  it("returns {} for null, arrays, primitives", () => {
    expect(asRecord(null)).toEqual({});
    expect(asRecord(undefined)).toEqual({});
    expect(asRecord([1, 2])).toEqual({});
    expect(asRecord("string")).toEqual({});
    expect(asRecord(42)).toEqual({});
  });
});

describe("asArray", () => {
  it("returns the array unchanged", () => {
    expect(asArray([1, 2, 3])).toEqual([1, 2, 3]);
  });
  it("returns [] for non-arrays", () => {
    expect(asArray(null)).toEqual([]);
    expect(asArray(undefined)).toEqual([]);
    expect(asArray({ length: 1 })).toEqual([]);
    expect(asArray("hello")).toEqual([]);
  });
});

describe("stringValue", () => {
  it("passes strings through", () => {
    expect(stringValue("hello")).toBe("hello");
  });
  it("converts numbers", () => {
    expect(stringValue(42)).toBe("42");
  });
  it("returns empty string for null/undefined", () => {
    expect(stringValue(null)).toBe("");
    expect(stringValue(undefined)).toBe("");
  });
});

describe("numberValue", () => {
  it("returns finite numbers as-is", () => {
    expect(numberValue(7)).toBe(7);
    expect(numberValue(0)).toBe(0);
  });
  it("parses numeric strings", () => {
    expect(numberValue("42")).toBe(42);
  });
  it("returns 0 for non-numeric input", () => {
    expect(numberValue(null)).toBe(0);
    expect(numberValue(undefined)).toBe(0);
    expect(numberValue("abc")).toBe(0);
    expect(numberValue(NaN)).toBe(0);
    expect(numberValue(Infinity)).toBe(0);
  });
});

describe("booleanValue", () => {
  it("converts truthy values", () => {
    expect(booleanValue(1)).toBe(true);
    expect(booleanValue("x")).toBe(true);
    expect(booleanValue(true)).toBe(true);
  });
  it("converts falsy values", () => {
    expect(booleanValue(0)).toBe(false);
    expect(booleanValue(false)).toBe(false);
    expect(booleanValue("")).toBe(false);
  });
  it("uses defaultValue when given undefined or null", () => {
    expect(booleanValue(undefined)).toBe(false);
    expect(booleanValue(null)).toBe(false);
    expect(booleanValue(undefined, true)).toBe(true);
    expect(booleanValue(null, true)).toBe(true);
  });
});

// --- normalizeGradeType ---

describe("normalizeGradeType", () => {
  it("maps 'assignment' to 'assign'", () => {
    expect(normalizeGradeType("assignment")).toBe("assign");
    expect(normalizeGradeType("Assignment")).toBe("assign");
    expect(normalizeGradeType(" Assignment ")).toBe("assign");
  });
  it("lowercases other types", () => {
    expect(normalizeGradeType("Quiz")).toBe("quiz");
    expect(normalizeGradeType("FORUM")).toBe("forum");
  });
});

// --- parseGradeItem ---

describe("parseGradeItem", () => {
  const base = {
    name: "Essay 1",
    item_type: "Assignment",
    grade: "85.00",
    range: "0–100",
    percentage: "85.00 %",
    weight: "10.00 %",
    contribution: "8.50",
    feedback: "Good work",
    url: "",
    status: "graded",
  };

  it("returns a correctly shaped GradeItem", () => {
    const result = parseGradeItem(base);
    expect(result).toMatchObject({
      name: "Essay 1",
      item_type: "Assignment",
      modname: "assign",
      grade: "85.00",
      status: "graded",
    });
    expect(result.cmid).toBeUndefined();
  });

  it("extracts modname and cmid from a valid mod URL", () => {
    const result = parseGradeItem({
      ...base,
      url: "https://moodle.example.edu/mod/assign/view.php?id=42",
    });
    expect(result.modname).toBe("assign");
    expect(result.cmid).toBe(42);
  });

  it("falls back gracefully when the URL is not a mod URL", () => {
    const result = parseGradeItem({
      ...base,
      item_type: "quiz",
      url: "https://moodle.example.edu/grade/report/user/index.php",
    });
    expect(result.modname).toBe("quiz");
    expect(result.cmid).toBeUndefined();
  });

  it("does not throw on malformed or empty URL", () => {
    expect(() => parseGradeItem({ ...base, url: "not-a-url" })).not.toThrow();
    expect(() => parseGradeItem({ ...base, url: "" })).not.toThrow();
  });

  it("returns empty strings for absent optional fields", () => {
    const result = parseGradeItem({});
    expect(result.name).toBe("");
    expect(result.grade).toBe("");
  });

  it("does not throw on null or empty input", () => {
    expect(() => parseGradeItem(null)).not.toThrow();
    expect(() => parseGradeItem({})).not.toThrow();
  });
});

// --- parseUserInfo ---

describe("parseUserInfo", () => {
  const fixture = {
    userid: 3,
    username: "student01",
    fullname: "Alice Student",
    sitename: "Demo Moodle",
    siteurl: "https://moodle.example.edu",
    lang: "en",
    timezone: "Pacific/Auckland",
  };

  it("maps all fields correctly", () => {
    expect(parseUserInfo(fixture)).toEqual({
      userid: 3,
      username: "student01",
      fullname: "Alice Student",
      sitename: "Demo Moodle",
      siteurl: "https://moodle.example.edu",
      lang: "en",
      timezone: "Pacific/Auckland",
    });
  });

  it("omits timezone when absent", () => {
    const { timezone: _tz, ...rest } = fixture;
    const result = parseUserInfo(rest);
    expect(result).not.toHaveProperty("timezone");
  });

  it("does not throw on empty input", () => {
    expect(() => parseUserInfo({})).not.toThrow();
    expect(() => parseUserInfo(null)).not.toThrow();
  });
});

// --- parseCourse ---

describe("parseCourse", () => {
  const fixture = {
    id: 10,
    shortname: "CS101",
    fullname: "Introduction to Computer Science",
    category: 2,
    visible: true,
    startdate: 1700000000,
    enddate: 1720000000,
  };

  it("returns a correctly shaped Course", () => {
    expect(parseCourse(fixture)).toEqual({
      id: 10,
      shortname: "CS101",
      fullname: "Introduction to Computer Science",
      category: 2,
      visible: true,
      startdate: 1700000000,
      enddate: 1720000000,
    });
  });

  it("omits enddate when absent", () => {
    const { enddate: _ed, ...rest } = fixture;
    const result = parseCourse(rest);
    expect(result).not.toHaveProperty("enddate");
  });

  it("omits enddate when enddate is 0", () => {
    const result = parseCourse({ ...fixture, enddate: 0 });
    expect(result).not.toHaveProperty("enddate");
  });

  it("defaults visible to true when absent", () => {
    const result = parseCourse({ id: 1, shortname: "X", fullname: "X", category: 0, startdate: 0 });
    expect(result.visible).toBe(true);
  });

  it("does not throw on null or empty input", () => {
    expect(() => parseCourse(null)).not.toThrow();
    expect(() => parseCourse({})).not.toThrow();
  });
});

// --- parseCourses ---

describe("parseCourses", () => {
  it("maps an array of raw courses", () => {
    const raw = [
      { id: 1, shortname: "A", fullname: "Course A", category: 1, visible: true, startdate: 0 },
      { id: 2, shortname: "B", fullname: "Course B", category: 1, visible: false, startdate: 0 },
    ];
    const result = parseCourses(raw);
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe(1);
    expect(result[1].visible).toBe(false);
  });

  it("returns empty array for non-array input", () => {
    expect(parseCourses(null)).toEqual([]);
    expect(parseCourses({})).toEqual([]);
  });
});

// --- parseActivity ---

describe("parseActivity", () => {
  const fixture = {
    id: 5,
    name: "Week 1 Lecture",
    modname: "page",
    url: "https://moodle.example.edu/mod/page/view.php?id=5",
    visible: true,
    description: "",
  };

  it("returns a correctly shaped Activity", () => {
    const result = parseActivity(fixture);
    expect(result).toMatchObject({
      id: 5,
      name: "Week 1 Lecture",
      modname: "page",
      visible: true,
    });
    expect(result.available).toBeUndefined();
    expect(result.completion).toBeUndefined();
  });

  it("sets available:false and availability_reason when uservisible is false", () => {
    const result = parseActivity({
      ...fixture,
      uservisible: false,
      availabilityinfo: "<p>Opens next week</p>",
    });
    expect(result.available).toBe(false);
    expect(result.availability_reason).toContain("Opens next week");
  });

  it("extracts completion state from completiondata", () => {
    const result = parseActivity({ ...fixture, completiondata: { state: 1 } });
    expect(result.completion).toBe(1);
  });

  it("extracts file_entries from contents array", () => {
    const result = parseActivity({
      ...fixture,
      contents: [
        { filename: "slides.pdf", fileurl: "https://moodle.example.edu/files/slides.pdf" },
      ],
    });
    expect(result.file_entries).toHaveLength(1);
    expect(result.file_entries?.[0].name).toBe("slides.pdf");
    expect(result.file_entries?.[0].requires_authentication).toBe(true);
  });

  it("omits file_entries when contents is absent", () => {
    const result = parseActivity(fixture);
    expect(result.file_entries).toBeUndefined();
  });

  it("does not throw on null or empty input", () => {
    expect(() => parseActivity(null)).not.toThrow();
    expect(() => parseActivity({})).not.toThrow();
  });
});

// --- parseSection ---

describe("parseSection", () => {
  const module = {
    id: 5,
    name: "Lecture",
    modname: "page",
    url: "https://moodle.example.edu/mod/page/view.php?id=5",
    visible: true,
  };
  const fixture = {
    id: 1,
    name: "Week 1",
    section: 1,
    visible: true,
    summary: "",
    modules: [module],
  };

  it("returns a correctly shaped Section with activities", () => {
    const result = parseSection(fixture);
    expect(result).toMatchObject({ id: 1, name: "Week 1", section: 1, visible: true });
    expect(result.activities).toHaveLength(1);
    expect(result.activities[0].id).toBe(5);
  });

  it("sets current when present", () => {
    const result = parseSection({ ...fixture, current: true });
    expect(result.current).toBe(true);
  });

  it("omits current when absent", () => {
    const result = parseSection(fixture);
    expect(result).not.toHaveProperty("current");
  });

  it("returns empty activities when modules is absent", () => {
    const result = parseSection({ ...fixture, modules: undefined });
    expect(result.activities).toEqual([]);
  });

  it("does not throw on null or empty input", () => {
    expect(() => parseSection(null)).not.toThrow();
    expect(() => parseSection({})).not.toThrow();
  });
});

// --- parseCourseContents ---

describe("parseCourseContents", () => {
  it("maps an array of raw sections", () => {
    const raw = [
      { id: 1, name: "Introduction", section: 0, visible: true, summary: "", modules: [] },
      { id: 2, name: "Week 1", section: 1, visible: true, summary: "", modules: [] },
    ];
    const result = parseCourseContents(raw);
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe(1);
    expect(result[1].name).toBe("Week 1");
  });

  it("returns empty array for non-array input", () => {
    expect(parseCourseContents(null)).toEqual([]);
  });
});

// --- parseCourseFormatState ---

describe("parseCourseFormatState", () => {
  const baseUrl = "https://moodle.example.edu";

  const stateWithCmlist = {
    section: [
      {
        id: 10,
        title: "Introduction",
        section: 0,
        visible: true,
        summary: "",
        cmlist: ["20", "21"],
      },
    ],
    cm: [
      {
        id: 20,
        name: "Welcome page",
        module: "page",
        url: "/mod/page/view.php?id=20",
        sectionid: "10",
        visible: true,
        uservisible: true,
      },
      {
        id: 21,
        name: "Assignment 1",
        module: "assign",
        url: "/mod/assign/view.php?id=21",
        sectionid: "10",
        visible: true,
        uservisible: true,
      },
    ],
  };

  it("returns sections with activities when cmlist is present", () => {
    const result = parseCourseFormatState(JSON.stringify(stateWithCmlist), baseUrl);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(10);
    expect(result[0].activities).toHaveLength(2);
    expect(result[0].activities[0].id).toBe(20);
    expect(result[0].activities[1].id).toBe(21);
  });

  it("resolves relative URLs against baseUrl", () => {
    const result = parseCourseFormatState(JSON.stringify(stateWithCmlist), baseUrl);
    expect(result[0].activities[0].url).toBe(`${baseUrl}/mod/page/view.php?id=20`);
  });

  it("falls back to activitiesBySection when cmlist is absent", () => {
    const stateNoCmlist = {
      section: [{ id: 10, title: "Intro", section: 0, visible: true, summary: "" }],
      cm: [
        { id: 20, name: "Page", module: "page", url: "", sectionid: "10", visible: true, uservisible: true },
      ],
    };
    const result = parseCourseFormatState(JSON.stringify(stateNoCmlist), baseUrl);
    expect(result[0].activities).toHaveLength(1);
    expect(result[0].activities[0].id).toBe(20);
  });

  it("sets available:false and availability_reason for restricted activities", () => {
    const state = {
      section: [{ id: 10, title: "Intro", section: 0, visible: true, summary: "", cmlist: ["20"] }],
      cm: [
        {
          id: 20,
          name: "Locked page",
          module: "page",
          url: "",
          sectionid: "10",
          visible: false,
          uservisible: false,
          availableinfo: "<p>Not yet open</p>",
        },
      ],
    };
    const result = parseCourseFormatState(JSON.stringify(state), baseUrl);
    expect(result[0].activities[0].available).toBe(false);
    expect(result[0].activities[0].availability_reason).toContain("Not yet open");
  });

  it("includes completion when completionstate is present", () => {
    const state = {
      section: [{ id: 10, title: "Intro", section: 0, visible: true, summary: "", cmlist: ["20"] }],
      cm: [
        { id: 20, name: "Page", module: "page", url: "", sectionid: "10", visible: true, uservisible: true, completionstate: 1 },
      ],
    };
    const result = parseCourseFormatState(JSON.stringify(state), baseUrl);
    expect(result[0].activities[0].completion).toBe(1);
  });

  it("sets parent when parentsectionid is present", () => {
    const state = {
      section: [
        { id: 10, title: "Parent", section: 0, visible: true, summary: "" },
        { id: 11, title: "Child", section: 1, visible: true, summary: "", parentsectionid: 10 },
      ],
      cm: [],
    };
    const result = parseCourseFormatState(JSON.stringify(state), baseUrl);
    expect(result[1].parent).toBe(10);
    expect(result[0]).not.toHaveProperty("parent");
  });

  it("accepts the state as a plain object (non-string)", () => {
    const result = parseCourseFormatState(stateWithCmlist, baseUrl);
    expect(result).toHaveLength(1);
    expect(result[0].activities).toHaveLength(2);
  });

  it("returns empty sections for empty input", () => {
    expect(parseCourseFormatState("{}", baseUrl)).toEqual([]);
    expect(parseCourseFormatState(null, baseUrl)).toEqual([]);
  });
});

// --- flattenActivities ---

describe("flattenActivities", () => {
  it("collects all activities from every section", () => {
    const sections = [
      {
        id: 1, name: "S1", section: 0, visible: true, summary: "",
        activities: [
          { id: 10, name: "A", modname: "page", url: "", visible: true, description: "" },
          { id: 11, name: "B", modname: "assign", url: "", visible: true, description: "" },
        ],
      },
      {
        id: 2, name: "S2", section: 1, visible: true, summary: "",
        activities: [
          { id: 12, name: "C", modname: "quiz", url: "", visible: true, description: "" },
        ],
      },
    ];
    const result = flattenActivities(sections);
    expect(result).toHaveLength(3);
    expect(result.map((a) => a.id)).toEqual([10, 11, 12]);
  });

  it("returns empty array for sections with no activities", () => {
    expect(flattenActivities([{ id: 1, name: "S", section: 0, visible: true, summary: "", activities: [] }])).toEqual([]);
    expect(flattenActivities([])).toEqual([]);
  });
});

// --- parseTodoItem ---

describe("parseTodoItem", () => {
  const fixture = {
    id: 100,
    name: "Essay submission",
    activityname: "Essay 1",
    modulename: "assign",
    timesort: 1750000000,
    overdue: false,
    url: "https://moodle.example.edu/mod/assign/view.php?id=5",
    eventtype: "due",
    course: {
      id: 10,
      fullname: "CS101",
      progress: 60,
    },
    action: {
      name: "Submit assignment",
      url: "https://moodle.example.edu/mod/assign/view.php?id=5&action=editsubmission",
      actionable: true,
    },
  };

  it("returns a correctly shaped TodoItem", () => {
    const result = parseTodoItem(fixture);
    expect(result).toMatchObject({
      id: 100,
      name: "Essay submission",
      activity_name: "Essay 1",
      modname: "assign",
      course_id: 10,
      course_name: "CS101",
      due_at: 1750000000,
      overdue: false,
      actionable: true,
      action_name: "Submit assignment",
      event_type: "due",
      course_progress: 60,
    });
  });

  it("omits course_progress when absent", () => {
    const { course: { progress: _p, ...restCourse }, ...rest } = fixture as typeof fixture & { course: { progress: number } };
    const result = parseTodoItem({ ...rest, course: restCourse });
    expect(result.course_progress).toBeUndefined();
  });

  it("falls back to timestart when timesort is absent", () => {
    const result = parseTodoItem({ ...fixture, timesort: 0, timestart: 1760000000 });
    expect(result.due_at).toBe(1760000000);
  });

  it("does not throw on null or empty input", () => {
    expect(() => parseTodoItem(null)).not.toThrow();
    expect(() => parseTodoItem({})).not.toThrow();
  });
});

// --- parseTodoItems ---

describe("parseTodoItems", () => {
  it("maps an array of raw todo items", () => {
    const raw = [
      {
        id: 1, name: "Task 1", activityname: "X", modulename: "assign",
        timesort: 100, overdue: false, url: "", eventtype: "due",
        course: { id: 1, fullname: "C1" }, action: { name: "do", url: "", actionable: true },
      },
    ];
    expect(parseTodoItems(raw)).toHaveLength(1);
    expect(parseTodoItems(null)).toEqual([]);
  });
});

// --- parseAlertNotification ---

describe("parseAlertNotification", () => {
  const fixture = {
    id: 55,
    subject: "Forum: New post",
    shortenedsubject: "New post",
    fullmessagehtml: "<p>Hello</p>",
    eventtype: "forum",
    component: "mod_forum",
    timecreated: 1700000000,
    timecreatedpretty: "1 hour ago",
    read: false,
    contexturl: "https://moodle.example.edu/mod/forum/view.php?id=3",
    contexturlname: "General discussion",
  };

  it("returns a correctly shaped AlertNotification", () => {
    const result = parseAlertNotification(fixture);
    expect(result).toMatchObject({
      id: 55,
      subject: "Forum: New post",
      short_subject: "New post",
      event_type: "forum",
      component: "mod_forum",
      created_at: 1700000000,
      read: false,
    });
  });

  it("extracts body text from fullmessagehtml", () => {
    const result = parseAlertNotification(fixture);
    expect(result.body).toContain("Hello");
  });

  it("falls back to fullmessage when no HTML", () => {
    const result = parseAlertNotification({ ...fixture, fullmessagehtml: "", text: "", fullmessage: "Plain text" });
    expect(result.body).toBe("Plain text");
  });

  it("does not throw on null or empty input", () => {
    expect(() => parseAlertNotification(null)).not.toThrow();
    expect(() => parseAlertNotification({})).not.toThrow();
  });
});

// --- parseAlertSummary ---

describe("parseAlertSummary", () => {
  const notification = {
    id: 1,
    subject: "Test",
    shortenedsubject: "T",
    fullmessagehtml: "<p>msg</p>",
    eventtype: "ev",
    component: "comp",
    timecreated: 100,
    timecreatedpretty: "now",
    read: true,
    contexturl: "",
    contexturlname: "",
  };
  const counts = { favourites: 2, types: { "1": 3, "2": 1, "3": 0 } };
  const unreadCounts = { favourites: 1, types: { "1": 1, "2": 0, "3": 0 } };

  it("returns a correctly shaped AlertSummary", () => {
    const result = parseAlertSummary(
      { notifications: [notification] },
      counts,
      unreadCounts,
    );
    expect(result).toMatchObject({
      notification_count: 1,
      unread_notification_count: 0,
      starred_message_count: 2,
      direct_message_count: 3,
      group_message_count: 1,
      self_message_count: 0,
      unread_starred_message_count: 1,
      unread_direct_message_count: 1,
    });
    expect(result.notifications).toHaveLength(1);
  });

  it("counts unread correctly", () => {
    const unread = { ...notification, read: false };
    const result = parseAlertSummary(
      { notifications: [unread, notification] },
      counts,
      unreadCounts,
    );
    expect(result.unread_notification_count).toBe(1);
  });

  it("does not throw on empty inputs", () => {
    expect(() => parseAlertSummary({}, {}, {})).not.toThrow();
    expect(() => parseAlertSummary(null, null, null)).not.toThrow();
  });
});

// --- parseForumPostAuthor ---

describe("parseForumPostAuthor", () => {
  const fixture = {
    id: 7,
    fullname: "Bob Instructor",
    urls: {
      profile: "https://moodle.example.edu/user/view.php?id=7",
      profileimage: "https://moodle.example.edu/user/pix.php/7/f1.jpg",
    },
  };

  it("returns a correctly shaped ForumPostAuthor", () => {
    expect(parseForumPostAuthor(fixture)).toEqual({
      id: 7,
      fullname: "Bob Instructor",
      profile_url: "https://moodle.example.edu/user/view.php?id=7",
      profile_image_url: "https://moodle.example.edu/user/pix.php/7/f1.jpg",
    });
  });

  it("does not throw on empty input", () => {
    expect(() => parseForumPostAuthor({})).not.toThrow();
    expect(() => parseForumPostAuthor(null)).not.toThrow();
  });
});

// --- parseForumPost ---

describe("parseForumPost", () => {
  const fixture = {
    id: 200,
    discussionid: 50,
    subject: "Re: Hello",
    message: "<p>Reply here</p>",
    urls: {
      view: "https://moodle.example.edu/mod/forum/discuss.php?d=50#p200",
      reply: "https://moodle.example.edu/mod/forum/post.php?reply=200",
    },
    author: {
      id: 7,
      fullname: "Bob",
      urls: { profile: "", profileimage: "" },
    },
    attachments: [],
    parentid: 199,
    timecreated: 1700000001,
    timemodified: 1700000002,
    unread: true,
    isdeleted: false,
    isprivatereply: false,
  };

  it("returns a correctly shaped ForumPost", () => {
    const result = parseForumPost(fixture);
    expect(result).toMatchObject({
      id: 200,
      discussion_id: 50,
      subject: "Re: Hello",
      unread: true,
      is_deleted: false,
      parent_id: 199,
    });
    expect(result.message_text).toContain("Reply here");
    expect(result.author.fullname).toBe("Bob");
  });

  it("does not throw on empty input", () => {
    expect(() => parseForumPost({})).not.toThrow();
    expect(() => parseForumPost(null)).not.toThrow();
  });
});

// --- parseForumDiscussion ---

describe("parseForumDiscussion", () => {
  const post = {
    id: 300,
    discussionid: 60,
    subject: "Main post",
    message: "<p>Body</p>",
    urls: { view: "https://moodle.example.edu/mod/forum/discuss.php?d=60#p300" },
    author: { id: 3, fullname: "Alice", urls: { profile: "", profileimage: "" } },
    attachments: [],
    parentid: 0,
    timecreated: 1700000000,
    timemodified: 1700000000,
    unread: false,
    isdeleted: false,
    isprivatereply: false,
  };

  it("returns a correctly shaped ForumDiscussion", () => {
    const result = parseForumDiscussion(
      { posts: [post], courseid: 10, cmid: 5, groupid: 0, groupname: "" },
      60,
    );
    expect(result).toMatchObject({
      id: 60,
      subject: "Main post",
      course_id: 10,
      forum_id: 5,
    });
    expect(result.posts).toHaveLength(1);
  });

  it("does not throw on empty input", () => {
    expect(() => parseForumDiscussion({}, 0)).not.toThrow();
    expect(() => parseForumDiscussion(null, 0)).not.toThrow();
  });
});
