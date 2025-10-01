#!/usr/bin/env node

const { Octokit } = require("@octokit/rest");
const fs = require("fs");
const path = require("path");
const { minimatch } = require("minimatch");

class ApprovalChecker {
	constructor(token, owner, repo, prNumber, codeApproversPath = null) {
		this.octokit = new Octokit({ auth: token });
		this.owner = owner;
		this.repo = repo;
		this.prNumber = prNumber;
		this.codeApproversPath = codeApproversPath;
	}

	async parseCodeApprovers() {
		const codeApproversPath =
			this.codeApproversPath || path.join(process.cwd(), "CODEAPPROVERS");

		if (!fs.existsSync(codeApproversPath)) {
			throw new Error(`❌ CODEAPPROVERS file not found: ${codeApproversPath}`);
		}

		const content = fs.readFileSync(codeApproversPath, "utf8");
		const lines = content.split("\n");
		const rules = [];

		for (const line of lines) {
			const trimmed = line.trim();

			// Skip empty lines and comments
			if (!trimmed || trimmed.startsWith("#")) {
				continue;
			}

			// Parse rule: pattern team1=count1 team2=count2
			const parts = trimmed.split(/\s+/);
			if (parts.length < 2) continue;

			const pattern = parts[0];
			const requirements = [];

			// Parse team requirements
			for (let i = 1; i < parts.length; i++) {
				const teamPart = parts[i];
				if (teamPart.includes("=")) {
					const [team, countStr] = teamPart.split("=");
					const count = parseInt(countStr) || 1;
					requirements.push({ team, count });
				} else {
					// Single team without count (default to 1)
					requirements.push({ team: teamPart, count: 1 });
				}
			}

			rules.push({ pattern, requirements });
		}

		return rules;
	}

	async getChangedFiles() {
		const { data: files } = await this.octokit.rest.pulls.listFiles({
			owner: this.owner,
			repo: this.repo,
			pull_number: this.prNumber,
		});

		return files.map((file) => file.filename);
	}

	async getApprovals() {
		const { data: reviews } = await this.octokit.rest.pulls.listReviews({
			owner: this.owner,
			repo: this.repo,
			pull_number: this.prNumber,
		});

		// Get unique approvers (latest review per user)
		const approvers = new Map();
		for (const review of reviews) {
			if (review.state === "APPROVED") {
				approvers.set(review.user.login, review.user.login);
			} else if (
				review.state === "CHANGES_REQUESTED" ||
				review.state === "DISMISSED"
			) {
				approvers.delete(review.user.login);
			}
		}

		return Array.from(approvers.values());
	}

	async getTeamMembers(team) {
		try {
			const { data: members } = await this.octokit.rest.teams.listMembersInOrg({
				org: this.owner,
				team_slug: team.replace("@", ""),
			});
			return members.map((member) => member.login);
		} catch (error) {
			console.warn(
				`Could not fetch team members for ${team}: ${error.message}`,
			);
			return [];
		}
	}

	async checkApprovals() {
		try {
			const rules = await this.parseCodeApprovers();
			const changedFiles = await this.getChangedFiles();
			const approvers = await this.getApprovals();

			const requirements = [];
			const unmetRequirements = [];

			// Check each rule against changed files
			for (const rule of rules) {
				const matchingFiles = changedFiles.filter((file) =>
					minimatch(file, rule.pattern, { matchBase: true }),
				);

				if (matchingFiles.length > 0) {
					for (const req of rule.requirements) {
						const teamMembers = await this.getTeamMembers(req.team);
						const teamApprovers = approvers.filter((approver) =>
							teamMembers.includes(approver),
						);

						const requirement = {
							team: req.team,
							required: req.count,
							current: teamApprovers.length,
							approvers: teamApprovers,
							files: matchingFiles,
						};

						requirements.push(requirement);

						if (teamApprovers.length < req.count) {
							unmetRequirements.push(requirement);
						}
					}
				}
			}

			const status = unmetRequirements.length === 0 ? "approved" : "blocked";

			// Format requirements for output - only show unmet requirements
			const unmetRequirementsText = unmetRequirements
				.map((req) => {
					return `❌ **${req.team}**: ${req.current}/${req.required} approvals (${req.approvers.join(", ") || "none"})`;
				})
				.join("\n");

			return { status, requirements: unmetRequirementsText };
		} catch (error) {
			console.error("Error checking approvals:", error);
			process.exit(1);
		}
	}
}

// Main execution
async function main() {
	// Get inputs from GitHub Actions context
	const token = process.env.GITHUB_TOKEN;
	const codeApproversPath = process.env.INPUT_CODEAPPROVERS_PATH;

	// Parse repository from GITHUB_REPOSITORY (format: owner/repo)
	const repository = process.env.GITHUB_REPOSITORY;
	if (!repository) {
		console.error("GITHUB_REPOSITORY environment variable not found");
		process.exit(1);
	}
	const [owner, repo] = repository.split("/");

	// Get PR number from event payload
	const eventPath = process.env.GITHUB_EVENT_PATH;
	if (!eventPath) {
		console.error("GITHUB_EVENT_PATH environment variable not found");
		process.exit(1);
	}
	const event = JSON.parse(fs.readFileSync(eventPath, "utf8"));
	const prNumber = event.pull_request?.number;

	if (!token || !owner || !repo || !prNumber) {
		console.error(
			"Missing required GitHub context. Make sure this action is triggered by a pull_request or pull_request_review event",
		);
		process.exit(1);
	}

	const checker = new ApprovalChecker(
		token,
		owner,
		repo,
		prNumber,
		codeApproversPath,
	);
	const result = await checker.checkApprovals();

	// Set outputs for GitHub Actions
	if (process.env.GITHUB_OUTPUT) {
		const fs = require("fs");
		fs.appendFileSync(process.env.GITHUB_OUTPUT, `status=${result.status}\n`);
		fs.appendFileSync(
			process.env.GITHUB_OUTPUT,
			`requirements=${result.requirements.replace(/\n/g, "\\n")}\n`,
		);
	}

	// Exit with appropriate code
	if (result.status === "blocked") {
		console.log("❌ PR blocked - approval requirements not met:");
		console.log(result.requirements);
		process.exit(1);
	} else {
		console.log("✅ All approval requirements met");
		process.exit(0);
	}
}

if (require.main === module) {
	main().catch(console.error);
}

module.exports = ApprovalChecker;
