# GitHub Focused Diff: developer commands. Run `make` for the list of targets.
# Follows agents/makefile.md. The toolchain is Node and npm; npm scripts in
# package.json remain the source of each command, and this file adds guards,
# artifact handling, and the CI entry points.

# ----------------------------------------------------------------------
# 1. System Guards & OS Diagnostics
# ----------------------------------------------------------------------
SHELL := bash
# GNU Make 3.81 (the macOS default) ignores .SHELLFLAGS; 3.82 and later honor it.
.SHELLFLAGS := -eu -o pipefail -c
.DELETE_ON_ERROR:
MAKEFLAGS += --warn-undefined-variables --no-builtin-rules

## (internal) Fail when a command is missing, naming the fix
guard/tool-%:
	@command -v $* >/dev/null 2>&1 || { echo "ERROR: '$*' is required but not installed."; exit 1; }

## (internal) Fail when a variable is empty
guard/env-%:
	@test -n "$($*)" || { echo "ERROR: variable '$*' must be set (make <target> $*=...)."; exit 1; }

# ----------------------------------------------------------------------
# 2. Environment & Variable Definitions
# ----------------------------------------------------------------------
# Identity. The build and package scripts fix these names, so they cannot be
# overridden from the command line; only the artifact locations can.
override PROJECT_NAME := github-focused-diff
VERSION := $(shell node -p "require('./package.json').version" 2>/dev/null || echo unknown)

# Directories
override DIST_DIR := dist
override E2E_DIR := dist-e2e
ARTIFACT_DIR ?= artifacts
SBOM_DIR ?= $(ARTIFACT_DIR)/sbom

# Toolchain
NPM ?= npm

ZIP := $(ARTIFACT_DIR)/$(PROJECT_NAME)-$(VERSION).zip

# ----------------------------------------------------------------------
# 3. Auto-Generated Dependencies
# ----------------------------------------------------------------------
# Toolchain-managed: npm and Vite own the dependency graph, so nothing is
# generated here.

# ----------------------------------------------------------------------
# 4. Help Target
# ----------------------------------------------------------------------
.DEFAULT_GOAL := help

## This help screen
help:
	@printf "Available targets:\n\n"
	@awk '/^[a-zA-Z\-_0-9%:\\\/]+/ { \
		helpMessage = match(lastLine, /^## (.*)/); \
		if (helpMessage) { \
			helpCommand = $$1; \
			helpMessage = substr(lastLine, RSTART + 3, RLENGTH); \
			gsub("\\\\", "", helpCommand); \
			gsub(":+$$", "", helpCommand); \
			printf "  \x1b[32;01m%-35s\x1b[0m %s\n", helpCommand, helpMessage; \
		} \
	} \
	{ lastLine = $$0 }' $(MAKEFILE_LIST) | sort -u
	@printf "\n"

# ----------------------------------------------------------------------
# 5. Core Build Pipeline
# ----------------------------------------------------------------------
# One production build (closed shadow roots) and one test build (dist-e2e,
# open shadow roots), so there is no debug and release split and no `run`.
# Load the result in Chrome from chrome://extensions with "Load unpacked".

node_modules/.package-lock.json: package.json package-lock.json
	$(NPM) ci

## Install dependencies from the lock file (only when it changed)
deps: guard/tool-node guard/tool-npm node_modules/.package-lock.json

## Install the Playwright Chromium browser used by the end-to-end tests
deps/browsers: deps
	npx playwright install chromium

## Type check and build the extension into dist/
build: deps
	$(NPM) run build
	@echo "Built: $(CURDIR)/$(DIST_DIR)"
	@echo "Load it: chrome://extensions, Developer mode, Load unpacked, choose $(CURDIR)/$(DIST_DIR)"

## Build the test extension into dist-e2e/ (open shadow roots)
build/e2e: deps
	$(NPM) run build:e2e
	@echo "Built: $(CURDIR)/$(E2E_DIR)"

## Rebuild dist/ on every change
dev: deps
	$(NPM) run dev

## Show how to load the built extension (the install step for an unpacked extension)
install: build
	@echo "Open chrome://extensions, turn on Developer mode, choose Load unpacked, and select:"
	@echo "  $(CURDIR)/$(DIST_DIR)"

## Build everything that ships
all: build

# ----------------------------------------------------------------------
# 6. QA, Linting, & Testing Suite
# ----------------------------------------------------------------------
## Type check with tsc
typecheck: deps
	$(NPM) run typecheck

## Lint code and Markdown (changes nothing)
lint: deps
	$(NPM) run lint
	$(NPM) run lint:md

## Format all files with Prettier (rewrites sources)
fmt: deps
	$(NPM) run format

## Check formatting (changes nothing)
fmt/check: deps
	$(NPM) run format:check

## Run the unit tests
test/unit: deps
	$(NPM) test

## Run the end-to-end tests against the built extension (needs deps/browsers)
test/e2e: deps
	$(NPM) run test:e2e

## Install the release zip into a fresh browser profile and check it loads (needs deps/browsers)
test/package: release/package
	GFD_PACKAGE_ZIP="$(ZIP)" npx playwright test tests/e2e/package.spec.ts

## Run the integration tests (the end-to-end suite)
test/integration: test/e2e

## Run the unit tests
test: test/unit

## Coverage is not configured for this project
coverage:
	@echo "Not applicable: no coverage tool is configured (see ENGINEERING.md section 11.4)."

## Run formatting check, type check, lint, and unit tests
check: fmt/check typecheck lint test

# ----------------------------------------------------------------------
# 7. Container & DevOps Commands
# ----------------------------------------------------------------------
# Not applicable: the project ships a browser extension, with no container or cluster.

# ----------------------------------------------------------------------
# 8. Database Management
# ----------------------------------------------------------------------
# Not applicable: the project has no database.

# ----------------------------------------------------------------------
# 9. Release & Artifact Packaging
# ----------------------------------------------------------------------
# Packaging only builds and checks files. It never publishes; the release
# process is in ENGINEERING.md section 10.4.

## Build and zip the extension into artifacts/ (never publishes)
release/package: build
	OUT_DIR="$(ARTIFACT_DIR)" $(NPM) run package
	@echo "Package: $(CURDIR)/$(ZIP)"

## Write SHA-256 sums next to the package
release/checksums: release/package guard/tool-shasum
	cd "$(ARTIFACT_DIR)" && shasum -a 256 "$(notdir $(ZIP))" > "$(notdir $(ZIP)).sha256"
	@echo "Checksums: $(CURDIR)/$(ZIP).sha256"

## Verify the package: checksum matches and the zip holds a manifest with this version
release/verify: release/checksums guard/tool-unzip
	cd "$(ARTIFACT_DIR)" && shasum -a 256 -c "$(notdir $(ZIP)).sha256"
	scripts/verify-package.sh "$(ZIP)" "$(VERSION)"

## Print every shipped library and its version
libs-version: deps
	scripts/libs-version.sh

## Write a CycloneDX SBOM of the shipped libraries to artifacts/sbom/bom.json
sbom: sbom/install
	SBOM_DIR="$(SBOM_DIR)" scripts/sbom.sh
	@echo "SBOM: $(CURDIR)/$(SBOM_DIR)/bom.json"

## Restore the pinned SBOM tool (a dev dependency, installed by npm ci)
sbom/install: deps
	@test -x node_modules/.bin/cyclonedx-npm || { echo "cyclonedx-npm is missing (dependencies were installed without dev tools); reinstalling with dev tools."; $(NPM) ci --include=dev; }
	@test -x node_modules/.bin/cyclonedx-npm || { echo "ERROR: cyclonedx-npm is still missing after npm ci."; exit 1; }

# ----------------------------------------------------------------------
# 10. CI/CD Strict Pipelines
# ----------------------------------------------------------------------
# Non-interactive, lock-file only, no automatic fixing, no publishing.

## CI: install from the lock file
ci/deps: guard/tool-node guard/tool-npm
	$(NPM) ci

## CI: format check, type check, and lint
ci/lint: ci/deps
	$(NPM) run format:check
	$(NPM) run typecheck
	$(NPM) run lint
	$(NPM) run lint:md

## CI: install the Playwright browser once for every target that needs it
ci/browsers: ci/deps
	npx playwright install --with-deps chromium

## CI: unit and end-to-end tests
ci/test: ci/deps ci/browsers
	$(NPM) test
	$(NPM) run test:e2e

## CI: build and audit the shipped dependencies
ci/build: ci/deps
	$(NPM) run build
	$(NPM) audit --omit=dev

## CI: package, write checksums and the SBOM, verify the zip, and install it on a fresh profile
ci/package: ci/build ci/browsers
	OUT_DIR="$(ARTIFACT_DIR)" $(NPM) run package
	cd "$(ARTIFACT_DIR)" && shasum -a 256 "$(notdir $(ZIP))" > "$(notdir $(ZIP)).sha256"
	SBOM_DIR="$(SBOM_DIR)" scripts/sbom.sh
	scripts/verify-package.sh "$(ZIP)" "$(VERSION)"
	GFD_PACKAGE_ZIP="$(ZIP)" npx playwright test tests/e2e/package.spec.ts
	@echo "Package: $(CURDIR)/$(ZIP)"

## CI: everything the pipeline checks
ci/all: ci/lint ci/test ci/package

# ----------------------------------------------------------------------
# 11. Housekeeping
# ----------------------------------------------------------------------
# Cleanup, least to most destructive. scripts/safe-path.sh runs before every
# removal and refuses an empty, absolute, parent, or tracked path, so an
# overridden ARTIFACT_DIR or SBOM_DIR cannot delete anything outside the build
# outputs. Cleaning twice succeeds.
CLEAN_PATHS := $(DIST_DIR) $(E2E_DIR) $(ARTIFACT_DIR) $(SBOM_DIR) test-results playwright-report coverage
DISTCLEAN_PATHS := node_modules .eslintcache

## Remove build outputs and test reports (dist, dist-e2e, artifacts, test-results)
clean: guard/env-DIST_DIR guard/env-E2E_DIR guard/env-ARTIFACT_DIR guard/env-SBOM_DIR
	scripts/safe-path.sh $(CLEAN_PATHS)
	rm -rf -- $(CLEAN_PATHS)
	@echo "Removed (if present): $(CLEAN_PATHS)"

## Remove build outputs, installed dependencies, and local caches
distclean: clean
	scripts/safe-path.sh $(DISTCLEAN_PATHS)
	rm -rf -- $(DISTCLEAN_PATHS)
	@echo "Removed (if present): $(DISTCLEAN_PATHS)"

## Remove distclean's files and the Playwright browser this project installed (CONFIRM=yes)
purge:
	@echo "purge removes: $(CLEAN_PATHS) $(DISTCLEAN_PATHS) and the Playwright browser installed for this project."
	@test "$(CONFIRM)" = "yes" || { echo "ERROR: set CONFIRM=yes to purge."; exit 1; }
	@if [ -x node_modules/.bin/playwright ]; then node_modules/.bin/playwright uninstall; fi
	$(MAKE) distclean

# ----------------------------------------------------------------------
# 12. Phony Declarations
# ----------------------------------------------------------------------
.PHONY: help
.PHONY: deps deps/browsers build build/e2e dev install all
.PHONY: typecheck lint fmt fmt/check test test/unit test/e2e test/package test/integration coverage check
.PHONY: release/package release/checksums release/verify libs-version sbom sbom/install
.PHONY: ci/deps ci/browsers ci/lint ci/test ci/build ci/package ci/all
.PHONY: clean distclean purge
