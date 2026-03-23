#!/bin/bash
set -euo pipefail

MAX_ITERATIONS=50
COMPLETE_SIGNAL="RALPH_ALL_TASKS_COMPLETE"

# Safety: ensure we're not on main
current_branch=$(git branch --show-current)
if [ "$current_branch" = "main" ] || [ "$current_branch" = "master" ]; then
  echo "ERROR: Refusing to run on $current_branch. Switch to a feature branch first."
  exit 1
fi

# Ensure progress.txt exists
touch progress.txt

for ((i=1; i<=MAX_ITERATIONS; i++)); do
  echo "=== Iteration $i / $MAX_ITERATIONS ==="

  result=$(claude --print --verbose --dangerously-skip-permissions -p \
    "@plans/tasks.json @progress.txt

    You are an autonomous coding agent. Follow these steps exactly:

    1. Run pwd to confirm your working directory.
    2. Read git log --oneline -20 and progress.txt to understand recent work.
    3. Read plans/tasks.json. Pick the lowest-id task where passes is 0.
    4. Implement the task. Work on ONE task only.
    5. Ensure it's working.
    6. APPEND a progress entry to progress.txt (never rewrite the file).
       Format: YYYY-MM-DD | Task #<id>: <name> | what was done | Next: what comes next
    7. Increment the task's passes field by 1 in plans/tasks.json.
    8. Git commit: 'Task #<id>: <name>'
    9. Check if ALL tasks in tasks.json have passes >= 1.
        - If yes, output exactly: RALPH_ALL_TASKS_COMPLETE
        - If no, output a one-line summary of what you did.

    Rules:
    - One task per iteration.
    - Prioritize execution over deliberation. Pick one approach and go.
    - Do not rewrite previous work.
    ") || {
    echo "WARNING: claude exited with code $? on iteration $i" | tee -a progress.txt
    continue
  }

  echo "$result"

  if echo "$result" | grep -qF "$COMPLETE_SIGNAL"; then
    echo "=== ALL TASKS COMPLETE after $i iterations ==="
    exit 0
  fi
done

echo "=== Reached max iterations ($MAX_ITERATIONS) ==="
exit 1
