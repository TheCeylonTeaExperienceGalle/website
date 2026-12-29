import importlib.util
import io
import json
from pathlib import Path
import unittest
import zipfile

spec = importlib.util.spec_from_file_location('security_report', Path(__file__).with_name('security-report.py'))
report = importlib.util.module_from_spec(spec)
spec.loader.exec_module(report)


class SecurityReportTests(unittest.TestCase):
    def fixtures(self):
        reports = {'npm-audit.json': {'vulnerabilities': {}}, 'semgrep.json': {'results': [], 'errors': []}, 'history-secrets.json': [], 'current-secrets.json': []}
        for name in ('booking-deps', 'booking-builder', 'website-build', 'tcte-booking', 'tcte-website', 'postgres-tools', 'postgres', 'gateway'):
            reports[f'{name}-trivy.json'] = {'Results': []}
        jobs = {name: 'success' for name in report.EXPECTED}
        return jobs, reports

    def render(self, jobs, reports):
        return report.render_report('a' * 40, 123, 'owner/repository', jobs, reports)

    def test_clean_requires_all_scanners_and_jobs(self):
        jobs, reports = self.fixtures()
        self.assertIn('No findings in this run.', self.render(jobs, reports))
        for name in report.EXPECTED:
            for conclusion in ('failure', 'skipped', 'cancelled', None):
                changed = dict(jobs, **{name: conclusion})
                self.assertNotIn('No findings in this run.', self.render(changed, reports))

    def test_missing_and_error_reports_never_clean(self):
        jobs, reports = self.fixtures()
        for name in reports:
            partial = {key: value for key, value in reports.items() if key != name}
            self.assertNotIn('No findings in this run.', self.render(jobs, partial))
        reports['semgrep.json']['errors'] = [{'message': 'error'}]
        self.assertIn('Unverified report', self.render(jobs, reports))

    def test_secrets_and_report_messages_never_reproduced(self):
        jobs, reports = self.fixtures()
        sensitive = 'SYNTHETIC_SECRET_VALUE_DO_NOT_PUBLISH'
        reports['history-secrets.json'] = [{'Secret': sensitive, 'Match': sensitive}]
        reports['semgrep.json']['results'] = [{'extra': {'message': sensitive}}]
        rendered = self.render(jobs, reports)
        self.assertNotIn(sensitive, rendered)
        self.assertIn('| Gitleaks | Findings | 1 |', rendered)

    def test_partial_container_results_are_labeled(self):
        jobs, reports = self.fixtures()
        del reports['gateway-trivy.json']
        reports['booking-deps-trivy.json']['Results'] = [{'Vulnerabilities': [{'VulnerabilityID': 'CVE-SYNTHETIC'}]}]
        self.assertIn('1 (incomplete)', self.render(jobs, reports))

    def test_unsafe_archive_names_and_oversized_entries_rejected(self):
        for name in ('../payload.json', '/payload.json', 'script.py'):
            archive = io.BytesIO()
            with zipfile.ZipFile(archive, 'w') as output:
                output.writestr(name, '{}')
            with self.assertRaises(ValueError):
                report.load_reports(archive.getvalue())
        archive = io.BytesIO()
        with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as output:
            output.writestr('large.json', ' ' * (report.MAX_JSON + 1))
        with self.assertRaises(ValueError):
            report.load_reports(archive.getvalue())

    def test_source_identity_is_validated(self):
        with self.assertRaises(ValueError):
            report.render_report('untrusted', 123, 'owner/repository', {}, {})


if __name__ == '__main__':
    unittest.main()
