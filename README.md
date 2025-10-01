# Multi-Approvals Action

A GitHub Action that enforces multi-approval requirements based on a `CODEAPPROVERS` file.

## Quick Start

1. Create a `CODEAPPROVERS` file in your repository root:

```bash
# Default approvers for all files
*       @project-admin

# Source code files
*.js    @frontend-team=2
*.css   @frontend-team @design=2

# Backend files
*.py    @backend-team=2
*.java  @backend-team=2

# Database files
*.sql   @database-team=2
/migrations/ @database-team=2

# Documentation
*.md    @docs-team @team-lead
/docs/  @docs-team=1

# Tests
/test/  @qa-team=1
*_test.* @qa-team=1
*_spec.* @qa-team=1

# Infrastructure
/terraform/ @devops-team=2
/docker/ @devops-team=1
```

2. Add the action to your workflow:

```yaml
name: Multi-Approvals Check

on:
  pull_request:
    types: [opened, synchronize, reopened]
  pull_request_review:
    types: [submitted, dismissed]

jobs:
  check-approvals:
    runs-on: ubuntu-latest
    if: github.event.pull_request.draft == false
    
    steps:
      - name: Checkout code
        uses: actions/checkout@v4
        with:
          fetch-depth: 0
          
      - name: Check approval requirements
        uses: markolson/multi-approvals-action@v1
        with:
          codeapprovers-path: 'CODEAPPROVERS.example'  # Optional: defaults to CODEAPPROVERS
```

## Format

Each line in `CODEAPPROVERS` specifies a file pattern and required approvers:

```
pattern @team1=count1 @team2=count2
```

- **Pattern**: File glob pattern (e.g., `*.js`, `/docs/`, `*_test.*`)
- **Team**: GitHub team name with `@` prefix
- **Count**: Number of approvals required (defaults to 1 if not specified)

## Examples

```bash
# Require 2 approvals from frontend-team for JS files
*.js @frontend-team=2

# Require 1 from frontend-team and 2 from design for CSS files  
*.css @frontend-team @design=2

# Require 1 approval from qa-team for test files
*_test.* @qa-team=1

# Require 2 approvals from devops-team for terraform files
/terraform/ @devops-team=2
```

## Inputs

- `codeapprovers-path`: Path to CODEAPPROVERS file (optional, defaults to `CODEAPPROVERS`)

All other values (GitHub token, repository info, PR number) are automatically detected from the GitHub Actions context.

## Outputs

- `status`: Approval status (`approved` or `blocked`)
- `requirements`: Unmet approval requirements (if blocked)