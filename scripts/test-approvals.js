#!/usr/bin/env node

const ApprovalChecker = require("./check-approvals.js");
const fs = require("fs");
const path = require("path");

// Mock GitHub API for testing
class MockOctokit {
	constructor() {
		this.reviews = [];
		this.files = [];
		this.teamMembers = new Map();
	}

	setReviews(reviews) {
		this.reviews = reviews;
	}

	setFiles(files) {
		this.files = files;
	}

	setTeamMembers(team, members) {
		this.teamMembers.set(team, members);
	}

	get rest() {
		return {
			pulls: {
				listFiles: async () => ({ data: this.files }),
				listReviews: async () => ({ data: this.reviews }),
			},
			teams: {
				listMembersInOrg: async ({ team_slug }) => {
					const members = this.teamMembers.get(team_slug) || [];
					return { data: members.map((login) => ({ login })) };
				},
			},
		};
	}
}

// Test scenarios
const testScenarios = [
	{
		name: "JavaScript files with insufficient approvals",
		files: ["src/app.js", "src/utils.js"],
		reviews: [{ user: { login: "frontend1" }, state: "APPROVED" }],
		teamMembers: {
			"project-admin": ["admin1", "admin2"],
			"frontend-team": ["frontend1", "frontend2", "frontend3"],
		},
		expectedStatus: "blocked",
		description: "Should block: needs 2 from frontend-team, only has 1",
	},
	{
		name: "JavaScript files with sufficient approvals",
		files: ["src/app.js", "src/utils.js"],
		reviews: [
			{ user: { login: "admin1" }, state: "APPROVED" },
			{ user: { login: "frontend1" }, state: "APPROVED" },
			{ user: { login: "frontend2" }, state: "APPROVED" },
		],
		teamMembers: {
			"project-admin": ["admin1", "admin2"],
			"frontend-team": ["frontend1", "frontend2", "frontend3"],
		},
		expectedStatus: "approved",
		description: "Should approve: has 2 from frontend-team",
	},
	{
		name: "CSS files with mixed approvals",
		files: ["src/styles.css", "src/components.css"],
		reviews: [
			{ user: { login: "admin1" }, state: "APPROVED" },
			{ user: { login: "frontend1" }, state: "APPROVED" },
			{ user: { login: "design1" }, state: "APPROVED" },
			{ user: { login: "design2" }, state: "APPROVED" },
		],
		teamMembers: {
			"project-admin": ["admin1", "admin2"],
			"frontend-team": ["frontend1", "frontend2", "frontend3"],
			design: ["design1", "design2", "design3"],
		},
		expectedStatus: "approved",
		description: "Should approve: has 1 from frontend-team and 2 from design",
	},
	{
		name: "Python files with insufficient approvals",
		files: ["src/api.py", "src/models.py"],
		reviews: [
			{ user: { login: "admin1" }, state: "APPROVED" },
			{ user: { login: "backend1" }, state: "APPROVED" },
		],
		teamMembers: {
			"project-admin": ["admin1", "admin2"],
			"backend-team": ["backend1", "backend2", "backend3"],
		},
		expectedStatus: "blocked",
		description: "Should block: needs 2 from backend-team, only has 1",
	},
];

async function runTests() {
	console.log("🧪 Running Multi-Approvals Action Tests\n");

	let passed = 0;
	let failed = 0;

	for (const scenario of testScenarios) {
		console.log(`📋 Testing: ${scenario.name}`);
		console.log(`   ${scenario.description}`);

		try {
			// Create mock checker
			const checker = new ApprovalChecker(
				"mock-token",
				"test-org",
				"test-repo",
				1,
				"CODEAPPROVERS.example",
			);

			// Replace octokit with mock
			checker.octokit = new MockOctokit();
			checker.octokit.setFiles(
				scenario.files.map((filename) => ({ filename })),
			);
			checker.octokit.setReviews(scenario.reviews);

			// Set up team members
			for (const [team, members] of Object.entries(scenario.teamMembers)) {
				checker.octokit.setTeamMembers(team, members);
			}

			const result = await checker.checkApprovals();

			if (result.status === scenario.expectedStatus) {
				console.log(`   ✅ PASSED`);
				passed++;
			} else {
				console.log(
					`   ❌ FAILED - Expected ${scenario.expectedStatus}, got ${result.status}`,
				);
				if (result.requirements) {
					console.log(`   Requirements: ${result.requirements}`);
				}
				failed++;
			}
		} catch (error) {
			console.log(`   ❌ ERROR - ${error.message}`);
			failed++;
		}

		console.log("");
	}

	console.log(`📊 Test Results: ${passed} passed, ${failed} failed`);

	if (failed > 0) {
		process.exit(1);
	} else {
		console.log("🎉 All tests passed!");
	}
}

// Run tests if this file is executed directly
if (require.main === module) {
	runTests().catch(console.error);
}

module.exports = { testScenarios, runTests };
