#!/usr/bin/env python3
"""Trusted workflow reporter: parse bounded JSON artifacts; never execute PR code."""
import io
import json
import os
from pathlib import Path
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
import zipfile

MARKER = '<!-- tcte-security-findings -->'
MAX_JSON = 8 * 1024 * 1024
MAX_ZIP = 16 * 1024 * 1024
EXPECTED = ('dependencies', 'secrets', 'sast', 'validation', 'containers')


def load_reports(data):
    reports = {}
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if len(entries) > 50 or sum(x.file_size for x in entries) > MAX_ZIP:
            raise ValueError('Report archive exceeds size limit')
        for entry in entries:
            name = entry.filename
            if not re.fullmatch(r'[A-Za-z0-9_-]+\.json', name) or entry.file_size > MAX_JSON:
                raise ValueError('Unexpected report entry')
            if name in reports:
                raise ValueError('Duplicate report entry')
            reports[name] = json.loads(archive.read(entry))
    return reports


def count_findings(reports, tool):
    if tool == 'dependencies':
        value = reports.get('npm-audit.json')
        if not isinstance(value, dict) or value.get('error') or not isinstance(value.get('vulnerabilities'), dict):
            return None
        return len(value['vulnerabilities'])
    if tool == 'secrets':
        values = [reports.get(n) for n in ('history-secrets.json', 'current-secrets.json')]
        if any(not isinstance(v, list) for v in values):
            return None
        return sum(len(v) for v in values)
    if tool == 'sast':
        value = reports.get('semgrep.json')
        if not isinstance(value, dict) or value.get('errors') or not isinstance(value.get('results'), list):
            return None
        return len(value['results'])
    if tool == 'containers':
        expected = ('booking-deps', 'booking-builder', 'website-build', 'tcte-booking', 'tcte-website', 'postgres-tools', 'postgres', 'gateway')
        available = [reports.get(f'{n}-trivy.json') for n in expected]
        present = [v for v in available if isinstance(v, dict) and isinstance(v.get('Results'), list)]
        count = sum(len(r.get('Vulnerabilities') or []) for v in present for r in v['Results'])
        return count if len(present) == len(expected) else (f'{count} (incomplete)' if present else None)
    return None


def render_report(sha, run_id, repository, jobs, reports):
    if not re.fullmatch(r'[0-9a-f]{40}', sha) or not re.fullmatch(r'[\w.-]+/[\w.-]+', repository):
        raise ValueError('Invalid source identity')
    run_id = int(run_id)
    names = {'dependencies': 'npm audit', 'secrets': 'Gitleaks', 'sast': 'Semgrep', 'containers': 'Trivy containers', 'validation': 'Tests, builds and workflow lint'}
    lines = [MARKER, '## Security scan findings', '', 'This comment is updated by the security workflow. Secret values stay redacted.', '', '| Field | Value |', '| --- | --- |', f'| Commit | `{sha}` |', f'| Workflow run | [View run](https://github.com/{repository}/actions/runs/{run_id}) |', '', '| Tool | Result | Findings |', '| --- | --- | --- |']
    for tool in ('sast', 'dependencies', 'secrets', 'containers', 'validation'):
        count = count_findings(reports, tool)
        conclusion = jobs.get(tool)
        if tool == 'validation':
            result = 'Passed' if conclusion == 'success' else 'Failed / incomplete'
            count = '—'
        elif conclusion != 'success':
            result = 'Failed / incomplete'
        elif count is None or isinstance(count, str):
            result = 'Unverified report'
        else:
            result = 'Clean' if count == 0 else 'Findings'
        lines.append(f'| {names[tool]} | {result} | {count if count is not None else "Unavailable"} |')
    clean = all(jobs.get(k) == 'success' for k in EXPECTED) and all(count_findings(reports, k) == 0 for k in EXPECTED if k != 'validation')
    lines += ['', 'No findings in this run.' if clean else 'Review the failed checks and downloadable reports in the workflow run. Missing or incomplete scans are not clean.']
    # Never include report messages, file contents, secret values, or artifact-controlled links.
    return '\n'.join(lines)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def request_api(path, token, method='GET', body=None):
    url = 'https://api.github.com' + path
    headers = {'Authorization': f'Bearer {token}', 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'}
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    return urllib.request.build_opener(NoRedirect).open(req, timeout=30)


def api_json(path, token, method='GET', body=None):
    with request_api(path, token, method, body) as response:
        return json.load(response)


def download_artifact(path, token):
    try:
        response = request_api(path, token)
    except urllib.error.HTTPError as error:
        if error.code != 302:
            raise
        location = error.headers.get('Location', '')
        if urllib.parse.urlsplit(location).scheme != 'https':
            raise ValueError('Artifact redirect must use HTTPS') from None
        # Never forward the GitHub authorization header to artifact storage.
        response = urllib.request.urlopen(location, timeout=60)
    with response:
        data = response.read(MAX_ZIP + 1)
    if len(data) > MAX_ZIP:
        raise ValueError('Artifact exceeds size limit')
    return data


def pages(path, token, key=None):
    items = []
    for page in range(1, 11):
        separator = '&' if '?' in path else '?'
        value = api_json(f'{path}{separator}per_page=100&page={page}', token)
        current = value[key] if key else value
        items.extend(current)
        if len(current) < 100:
            return items
    raise ValueError('Pagination limit exceeded')


def write_job_summary(directory):
    reports = {}
    for path in Path(directory).glob('*.json'):
        if not re.fullmatch(r'[A-Za-z0-9_-]+\.json', path.name) or path.stat().st_size > MAX_JSON:
            raise ValueError('Unexpected report file')
        reports[path.name] = json.loads(path.read_text(encoding='utf8'))
    results = json.loads(os.environ['JOB_RESULTS'])
    jobs = {key: value['result'] for key, value in results.items()}
    body = render_report(os.environ['SOURCE_SHA'], os.environ['GITHUB_RUN_ID'], os.environ['GITHUB_REPOSITORY'], jobs, reports)
    with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf8') as output:
        output.write(body + '\n')


def main():
    if len(sys.argv) == 3 and sys.argv[1] == '--summary':
        write_job_summary(sys.argv[2])
        return
    token = os.environ['GITHUB_TOKEN']
    repository = os.environ['GITHUB_REPOSITORY']
    event = json.load(open(os.environ['GITHUB_EVENT_PATH'], encoding='utf8'))
    run = event['workflow_run']
    run_id = int(run['id'])
    if run.get('event') != 'pull_request' or run.get('path') != '.github/workflows/security.yml':
        return
    prefix = f'/repos/{repository}'
    current = api_json(f'{prefix}/actions/runs/{run_id}', token)
    if current.get('run_attempt') != run.get('run_attempt') or current.get('status') != 'completed':
        return
    # Match the actual head SHA/repository; never trust a PR number inside an artifact.
    candidates = pages(f'{prefix}/pulls?state=open', token)
    prs = [pr for pr in candidates if pr['head']['sha'] == run['head_sha'] and pr['head']['repo']['full_name'] == run['head_repository']['full_name']]
    latest = pages(f'{prefix}/actions/workflows/{run["workflow_id"]}/runs?event=pull_request&head_sha={run["head_sha"]}', token, 'workflow_runs')
    if not latest or max(latest, key=lambda value: int(value['id']))['id'] != run_id:
        return
    jobs = {j['name']: j['conclusion'] for j in pages(f'{prefix}/actions/runs/{run_id}/jobs', token, 'jobs')}
    reports = {}
    for artifact in pages(f'{prefix}/actions/runs/{run_id}/artifacts', token, 'artifacts'):
        if artifact['name'] in ('dependency-report', 'secret-reports', 'sast-report', 'container-reports') and not artifact['expired']:
            parsed = load_reports(download_artifact(f'{prefix}/actions/artifacts/{int(artifact["id"])}/zip', token))
            if reports.keys() & parsed.keys():
                raise ValueError('Duplicate reports across artifacts')
            reports.update(parsed)
    body = render_report(run['head_sha'], run_id, repository, jobs, reports)
    for pr in prs:
        comments = pages(f'{prefix}/issues/{int(pr["number"])}/comments', token)
        own = next((c for c in comments if c['user']['login'] == 'github-actions[bot]' and c.get('body', '').startswith(MARKER)), None)
        if own:
            api_json(f'{prefix}/issues/comments/{int(own["id"])}', token, 'PATCH', {'body': body})
        else:
            api_json(f'{prefix}/issues/{int(pr["number"])}/comments', token, 'POST', {'body': body})


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('Security report publishing failed; inspect the source run. No artifact content or credentials were logged.', file=sys.stderr)
        sys.exit(1)
