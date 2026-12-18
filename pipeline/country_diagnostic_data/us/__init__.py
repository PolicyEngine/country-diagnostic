"""The US economy tracker's data pipeline (PLAN-US.md).

Everything US lives in this package so the UK pipeline is untouched: the
registry is ``pipeline/config/us/series.yaml``, the outputs go to
``public/data/us/`` and the schemas are ``schemas/us/``. Shared pieces
(baseline, transforms, heat-map rows, file writing) are imported from the
UK modules.

Commands: ``country-diagnostic-data us-fetch | us-build | us-households |
us-validate``.
"""
