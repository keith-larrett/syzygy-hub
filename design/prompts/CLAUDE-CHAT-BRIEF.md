# Prompt for a Claude chat

**How to use it:** start a new chat (or a Project named "Syzygy Hub"), attach `Syzygy-Hub-Design.pdf` from the bundle, and paste the prompt below. In a Project, also add `HANDOFF-SPEC.md`, `tokens/tokens.json` and `data/sample-data.json` to the Project knowledge.

**Model:** Opus suits the planning and decision questions here.

---

```
Attached is the complete UI and UX design for the Syzygy Woodworks Hub, the private PWA for my one-person cabinetry shop: a spec, the style guide, components, every screen on phone, tablet and laptop, the interaction states, and storyboards for my seven key workflows.

I'll build it with Claude Code (plain web tech, Firestore with offline persistence, Google sign-in, hosted on Bluehost at /apps/hub/).

Please help me plan the build:
1. Read the spec and screens. Tell me anything that looks inconsistent or under-specified for a developer.
2. Help me decide the open questions in section 10 of the spec, starting with how amber and negative running profit should relate.
3. Turn the phased build plan into a set of Claude Code prompts, one per phase, each with clear acceptance checks. For each prompt, recommend which model and effort level to use.
```
