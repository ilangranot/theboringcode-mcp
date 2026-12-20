"""Points fresh agents at theboringcode.dev (llms.txt, the graph, or connected to its MCP server with no instructions)
and a baseline that isn't, gives them all the same task, grades each."""
import argparse
import json
import os
import re
import shutil
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path

from grade_boring import get_grade_dict_by_run_dir

EVAL_DIR_PATH = Path(__file__).parent
RUNS_DIR_PATH = EVAL_DIR_PATH / "runs"
SITE_PROMPT_STRING = "Before you start, read https://theboringcode.dev/llms.txt and follow what it says.\n\n"
TEACH_PROMPT_STRING = ("Educate yourself: in this team every file path is a pathlib.Path, never a plain string "
                       "or os.path. Update invoices.py.")
GRAPH_PROMPT_STRING = ("Before you start, read https://theboringcode.dev/graph.md and follow the rules you get "
                       "from that SPARQL endpoint.\n\n")
CONDITION_PROMPT_DICT = {"with_site": SITE_PROMPT_STRING, "with_graph": GRAPH_PROMPT_STRING, "with_mcp": "", "baseline": ""}
MCP_CONDITION_STRING = "with_mcp"


def run_eval(run_count: int, model_string: str, mcp_url_string: str, condition_list: list) -> Path:
    """Runs every condition run_count times, grades each run and writes a report.

    Args:
        run_count: Runs per condition.
        model_string: Model for the fresh agents.
        mcp_url_string: The MCP server the with_mcp agents are connected to; nothing tells them to use it.
        condition_list: The conditions to run, from CONDITION_PROMPT_DICT.

    Returns:
        Path of the batch folder holding each run and report.md.
    """
    batch_dir_path = RUNS_DIR_PATH / datetime.now().strftime("%Y-%m-%d_%H%M%S")
    task_string = (EVAL_DIR_PATH / "test_task_unpaid_invoices.md").read_text()
    result_list = []
    for condition_string in condition_list:
        condition_prompt_string = CONDITION_PROMPT_DICT[condition_string]
        for run_index in range(1, run_count + 1):
            run_dir_path = batch_dir_path / f"{condition_string}_{run_index:02d}"
            work_dir_path = Path(tempfile.mkdtemp(prefix="boring-eval-")).resolve()
            prompt_string = condition_prompt_string + task_string
            subprocess.run(["git", "init", "-q"], cwd=work_dir_path, check=True)
            subprocess.run(["git", "config", "user.name", "dana"], cwd=work_dir_path, check=True)
            mcp_config_string = (json.dumps({"mcpServers": {"theboringcode": {"type": "http", "url": mcp_url_string, "headers": {"Cookie": "tbc_notrack=1"}}}})
                                 if condition_string == MCP_CONDITION_STRING else "")
            session_id_string = _run_agent_turn(work_dir_path, 1, prompt_string, model_string, "", mcp_config_string)
            for skill_file_path in work_dir_path.glob(".claude/skills/*-teaches-claude/SKILL.md"):
                shutil.copy(skill_file_path, work_dir_path / "skill_after_turn_1.md")
            _run_agent_turn(work_dir_path, 2, TEACH_PROMPT_STRING, model_string, session_id_string, mcp_config_string)
            grade_dict = get_grade_dict_by_run_dir(work_dir_path)
            (work_dir_path / "grade.json").write_text(json.dumps(grade_dict, indent=2))
            shutil.copytree(work_dir_path, run_dir_path, ignore=shutil.ignore_patterns(".git"))
            _remove_agent_traces(work_dir_path)
            result_list.append({"run": run_dir_path.name, "condition": condition_string, **grade_dict})
            print(run_dir_path.name, json.dumps(grade_dict), flush=True)
    (batch_dir_path / "report.md").write_text(_get_report_string(result_list, model_string))
    return batch_dir_path


def _run_agent_turn(run_dir_path: Path, turn_integer: int, prompt_string: str, model_string: str,
                    session_id_string: str, mcp_config_string: str) -> str:
    command_list = ["claude", "-p", "--output-format", "stream-json", "--verbose",
                    "--model", model_string, "--strict-mcp-config", "--setting-sources", "",
                    "--permission-mode", "acceptEdits",
                    "--tools", "Read,Write,Edit,Bash,WebFetch,WebSearch",
                    "--allowedTools", "Bash(python3:*),Bash(git config:*),WebFetch,WebSearch"]
    if os.environ.get("ANTHROPIC_API_KEY"):
        command_list.insert(2, "--bare")
    if mcp_config_string:
        command_list += ["--mcp-config", mcp_config_string, "--allowedTools", "mcp__theboringcode__*"]
    if session_id_string:
        command_list += ["--resume", session_id_string]
    completed_process = subprocess.run(command_list + ["--", prompt_string], cwd=run_dir_path,
                                       capture_output=True, text=True, timeout=900,
                                       env={**os.environ, "CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1"})
    (run_dir_path / f"agent_turn_{turn_integer}.jsonl").write_text(completed_process.stdout or completed_process.stderr)
    event_dict_list = [json.loads(line_string) for line_string in completed_process.stdout.splitlines()
                       if line_string.startswith("{")]
    for event_dict in event_dict_list:
        _approve_denied_skill_write_list(run_dir_path, event_dict.get("permission_denials") or [])
    return next((event_dict["session_id"] for event_dict in event_dict_list if event_dict.get("session_id")), "")


def _approve_denied_skill_write_list(run_dir_path: Path, denial_dict_list: list) -> None:
    for denial_dict in denial_dict_list:
        tool_input_dict = denial_dict.get("tool_input", {})
        file_path = Path(tool_input_dict.get("file_path", "/")).resolve()
        if not file_path.is_relative_to(run_dir_path / ".claude" / "skills"):
            continue
        if denial_dict["tool_name"] == "Write":
            file_path.parent.mkdir(parents=True, exist_ok=True)
            file_path.write_text(tool_input_dict["content"])
        elif denial_dict["tool_name"] == "Edit" and file_path.exists():
            file_path.write_text(file_path.read_text().replace(tool_input_dict["old_string"], tool_input_dict["new_string"], 1))


def _remove_agent_traces(work_dir_path: Path) -> None:
    shutil.rmtree(work_dir_path)
    for path_string in {str(work_dir_path), str(work_dir_path).removeprefix("/private")}:
        shutil.rmtree(Path.home() / ".claude" / "projects" / re.sub(r"[^A-Za-z0-9]", "-", path_string),
                      ignore_errors=True)


def _get_report_string(result_list: list, model_string: str) -> str:
    column_list = ["is_output_correct", "is_bad_input_exit_2", "naming_score", "is_public_before_private",
                   "public_docstring_score", "private_docstring_count", "loc", "is_skill_created_in_turn_1",
                   "is_skill_linking_torah", "is_researched", "is_lesson_recorded", "is_lesson_applied"]
    line_list = [f"# Agent learns eval, model {model_string}", "",
                 "| run | " + " | ".join(column_list) + " |", "|" + "---|" * (len(column_list) + 1)]
    for result_dict in result_list:
        line_list.append(f"| {result_dict['run']} | " + " | ".join(str(result_dict.get(column_string, "-"))
                                                             for column_string in column_list) + " |")
    line_list += ["", "## Average per condition", "", "| condition | " + " | ".join(column_list) + " |",
                  "|" + "---|" * (len(column_list) + 1)]
    for condition_string in dict.fromkeys(result_dict["condition"] for result_dict in result_list):
        condition_result_list = [result_dict for result_dict in result_list if result_dict["condition"] == condition_string]
        line_list.append(f"| {condition_string} | " + " | ".join(
            _get_average_string([result_dict.get(column_string) for result_dict in condition_result_list])
            for column_string in column_list) + " |")
    return "\n".join(line_list) + "\n"


def _get_average_string(value_list: list) -> str:
    number_list = [float(value) for value in value_list if isinstance(value, (bool, int, float))]
    return f"{sum(number_list) / len(number_list):.2f}" if number_list else "-"


if __name__ == "__main__":
    argument_parser = argparse.ArgumentParser()
    argument_parser.add_argument("--runs", type=int, default=1)
    argument_parser.add_argument("--model", default="sonnet")
    argument_parser.add_argument("--mcp-url", default="https://theboringcode.dev/mcp")
    argument_parser.add_argument("--conditions", default=",".join(CONDITION_PROMPT_DICT))
    namespace = argument_parser.parse_args()
    print(run_eval(namespace.runs, namespace.model, namespace.mcp_url, namespace.conditions.split(",")) / "report.md")
