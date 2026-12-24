// The review engine finds the Torah's checkable rule breaks in a diff, and stays quiet on boring code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getReviewFindingList, getReviewReportString } from "../src/agent/torah_review.js";
import { getValidTorahStore } from "../scripts/ontology/torah_graph.mjs";
import { getDecisionTreeList, getWalkDict } from "../src/decisions/decision_walker.js";

test("Python: badly named list, string, boolean and dict are found with their lines", () => {
  const findingList = getReviewFindingList(getNewFileDiffString("invoices.py", [
    "def get_unpaid_invoice_list(customer_id: str) -> list:",
    "    rows = []",
    "    paid = False",
    "    by_id = {}",
    "    title = f\"{customer_id}\"",
    "    return rows",
  ]));
  assert.deepEqual(findingList.map((finding) => [finding.lineInteger, finding.ruleString, finding.messageString.split("`")[1]]),
    [[1, "naming", "customer_id"], [2, "naming", "rows"], [3, "naming", "paid"], [4, "naming", "by_id"], [5, "naming", "title"]]);
});

test("Python: boring names, public before private and docs on public only pass clean", () => {
  assert.deepEqual(getReviewFindingList(getNewFileDiffString("invoices.py", [
    "def get_invoice_list_by_customer_id(customer_id_string: str) -> list:",
    "    \"\"\"Gets the invoices.\"\"\"",
    "    invoice_list = []",
    "    is_paid = False",
    "    return _get_row_list(invoice_list, is_paid)",
    "",
    "def _get_row_list(invoice_list: list, is_paid: bool) -> list:",
    "    return invoice_list",
  ])), []);
});

test("Python: a private method before a public one, and docs on a private method, are found", () => {
  const findingList = getReviewFindingList(getNewFileDiffString("tool.py", [
    "def _get_row_list():",
    "    \"\"\"Private docs.\"\"\"",
    "    return []",
    "def get_report_string():",
    "    return \"\"",
  ]));
  assert.deepEqual(findingList.map((finding) => [finding.lineInteger, finding.ruleString]), [[1, "docs"], [4, "structure"]]);
});

test("JavaScript/TypeScript and Java naming are checked; unknown file types are skipped", () => {
  const javascriptFindingList = getReviewFindingList(getNewFileDiffString("app.ts", ["const items = [];", "let done = false;", "function f(name: string) {}", "const invoiceList = [];"]));
  assert.deepEqual(javascriptFindingList.map((finding) => finding.messageString.split("`")[1]), ["items", "done", "name"]);
  const javaFindingList = getReviewFindingList(getNewFileDiffString("App.java", ["  List<Invoice> invoices = new ArrayList<>();", "  String customerIdString = id;", "  boolean ready = true;"]));
  assert.deepEqual(javaFindingList.map((finding) => finding.messageString.split("`")[1]), ["invoices", "ready"]);
  assert.deepEqual(getReviewFindingList(getNewFileDiffString("notes.md", ["paid = False"])), []);
});

test("line numbers follow the hunk header; removed lines are ignored", () => {
  const diffString = "--- a/a.py\n+++ b/a.py\n@@ -10,3 +10,3 @@\n context = 1\n-old = []\n+rows = []\n";
  assert.deepEqual(getReviewFindingList(diffString).map((finding) => finding.lineInteger), [11]);
});

test("the report names each finding with its Torah rule, and is empty when clean", () => {
  assert.equal(getReviewReportString([]), "");
  const reportString = getReviewReportString(getReviewFindingList(getNewFileDiffString("a.py", ["rows = []"])));
  assert.match(reportString, /1 change\(s\) break the Torah/);
  assert.match(reportString, /a\.py:1 `rows` holds a list.*\(https:\/\/theboringcode\.dev\/the_torah\/01_naming\.md\)/);
});

test("every finding's path is a real walk on the decision graph", async () => {
  const torahStore = await getValidTorahStore();
  const treeDictList = getDecisionTreeList(torahStore);
  const findingList = getReviewFindingList(getNewFileDiffString("invoices.py", ["def _get_row_list(name: str):", "    \"\"\"Private docs.\"\"\"", "    rows = []", "    paid = False", "    by_id = {}", "    title = \"x\"", "def get_report_string():", "    return title"]));
  assert.equal(new Set(findingList.map(({ pathString }) => pathString)).size, 6);
  findingList.forEach(({ pathString }) => {
    const [treeIdString, stepPathString] = pathString.split(": ");
    const stepList = stepPathString.split(" > ").slice(0, -1).map((stepString) => stepString.split("="));
    const treeDict = treeDictList.find(({ idString }) => idString === treeIdString);
    assert.equal(getWalkDict(torahStore, treeDict, stepList.map(([decisionString, answerString]) => ({ decisionString, answerString }))).pathString, pathString);
  });
});

function getNewFileDiffString(fileString, lineList) {
  return `diff --git a/${fileString} b/${fileString}\nnew file mode 100644\n--- /dev/null\n+++ b/${fileString}\n@@ -0,0 +1,${lineList.length} @@\n${lineList.map((lineString) => `+${lineString}`).join("\n")}\n`;
}
