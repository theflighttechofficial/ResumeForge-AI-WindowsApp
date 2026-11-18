# Changelog

All notable changes to ResumeForge AI. Versions follow the desktop app (`desktop/package.json`).

## [1.0.2] — 2026-11-18

### Fixed
- Resume upload no longer fails intermittently: the file is read fully before sending (files open in Word or syncing in OneDrive), a transient failure is retried once automatically, a slow online AI can no longer block the upload (the rule-based reading is used after 90 s), and unexpected reader errors give a clear message instead of a generic error.
- Upload failures and UI errors are now written to the local log file to make problems easier to diagnose.

## [1.0.1] — 2026-11-04

### Added
- **Toolkit** page: cover letter writer, whole-section rewrite with before/after, offline writing check, interview prep.
- **Next steps** on Applications: follow-up, interview, tailoring and stale-application reminders.
- Job card shortcuts: check & tailor, write cover letter, interview prep.
- Microsoft Store (MSIX) package alongside the NSIS installer.

### Changed
- The desktop app opens straight into your data — no sign-in screen. Data from the most recently used local account is copied (not moved) on first start. `RF_ACCOUNTS=on` brings accounts back.
- Better AI bullet rewrites: up to 3 options, job keywords the same role already shows, cleaner output, safest options first.
- More offline rewrite rules ("Used X to Y", "My role was to…", filler words).
- Resume import recognises more headings ("Career History", "Toolkit", "SKILLS: …" on one line), guesses unknown sections from their content, and lists skills named in experience when there is no Skills section.

## [1.0.0] — 2026-10-24

First release: ATS Analyzer with fix plan, Job Matcher, Optimize, Resume Builder with PDF/DOCX export, application tracker, local AI with Ollama, opt-in online AI with your own key, Windows installer and self-hosted web edition.

[1.0.2]: https://github.com/theflighttechofficial/ResumeForge-AI-WindowsApp/releases/tag/v1.0.2
[1.0.1]: https://github.com/theflighttechofficial/ResumeForge-AI-WindowsApp/releases/tag/v1.0.1
[1.0.0]: https://github.com/theflighttechofficial/ResumeForge-AI-WindowsApp/releases/tag/v1.0.0
