# Review compute

A full blind review council is the most expensive check this repo has, so it
needs a change worth reviewing.

- Run a full council only after a visual or behavioral change, or after
  batching several concrete fixes into one candidate. Copy-only tweaks and
  single-line fixes don't qualify on their own.
- Check a small delta with one reviewer plus the evidence summary. Escalate
  to a full council when that reviewer finds a material defect.
- Stop when two consecutive councils land within 0.1 of each other and
  neither finds a material defect. Report the plateau and ask before
  spending another council chasing score noise, even if a numeric target
  hasn't been reached.
- Request automated PR review once, at the final head. Don't request it for
  a PR that's about to merge anyway.
