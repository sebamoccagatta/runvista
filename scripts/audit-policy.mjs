// Política de auditoría de dependencias. Ante cualquier dato que no se pueda interpretar lanza
// un error: una auditoría incompleta nunca cuenta como satisfactoria.

const SEVERITIES = ['info', 'low', 'moderate', 'high', 'critical'];
const BLOCKING = new Set(['high', 'critical']);
const GHSA = /^GHSA(?:-[23456789cfghjmpqrvwx]{4}){3}$/;
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value) {
  return typeof value === 'string' && value.trim() !== '';
}

/**
 * Interpreta la salida de `pnpm audit --json`. El código de salida no alcanza: pnpm devuelve 1
 * tanto si hay avisos como si falla el servicio.
 */
export function parseAuditReport(stdout, exitCode) {
  let report;

  try {
    report = JSON.parse(stdout);
  } catch {
    throw new Error('the audit did not return valid JSON');
  }

  if (!isObject(report)) {
    throw new Error('the audit returned an unexpected format');
  }

  if (report.error) {
    throw new Error(`the audit service failed: ${report.error.code ?? 'unknown error'}`);
  }

  const { advisories, metadata } = report;

  if (!isObject(advisories) || !isObject(metadata?.vulnerabilities)) {
    throw new Error('the audit returned an unexpected format');
  }

  if (!Number.isInteger(metadata.totalDependencies) || metadata.totalDependencies < 1) {
    throw new Error('the audit did not analyze any dependency');
  }

  const findings = Object.values(advisories).flatMap((advisory) => {
    const { github_advisory_id: id, module_name: name, severity, findings: affected } = advisory;

    if (!isText(id) || !isText(name) || !SEVERITIES.includes(severity)) {
      throw new Error('the audit returned an advisory with missing data');
    }

    if (!Array.isArray(affected) || affected.length === 0) {
      throw new Error(`the audit did not report affected versions for ${id}`);
    }

    return affected.map(({ version, paths }) => {
      if (!isText(version)) {
        throw new Error(`the audit did not report affected versions for ${id}`);
      }

      return {
        advisory: id,
        package: name,
        version,
        severity,
        title: advisory.title ?? '',
        path: Array.isArray(paths) ? (paths[0] ?? '') : '',
      };
    });
  });

  // Si el resumen cuenta más avisos que el detalle, falta alguno. Pasa, por ejemplo, con
  // `auditConfig.ignoreGhsas` de pnpm, que los oculta por fuera de esta política.
  for (const severity of SEVERITIES) {
    const summarized = metadata.vulnerabilities[severity] ?? 0;
    const detailed = findings.filter((finding) => finding.severity === severity).length;

    if (summarized > detailed || (summarized === 0 && detailed > 0)) {
      throw new Error(`the audit summary does not match its ${severity} advisories`);
    }
  }

  if (exitCode !== (findings.length > 0 ? 1 : 0)) {
    throw new Error(`the audit ended with an unexpected exit code: ${exitCode}`);
  }

  return findings;
}

/** Valida el archivo de excepciones. `readReference` devuelve el texto del documento citado. */
export function parseExceptions(text, readReference) {
  const exceptions = JSON.parse(text);

  if (!Array.isArray(exceptions)) {
    throw new Error('the exceptions file must be a list');
  }

  const seen = new Set();

  for (const exception of exceptions) {
    const label = exception?.advisory ?? 'without advisory';

    if (!GHSA.test(exception?.advisory ?? '')) {
      throw new Error(`exception ${label}: the advisory must be an exact GHSA`);
    }

    if (!isText(exception.package) || !EXACT_VERSION.test(exception.version ?? '')) {
      throw new Error(`exception ${label}: the package and an exact version are required`);
    }

    if (!SEVERITIES.includes(exception.severity)) {
      throw new Error(`exception ${label}: the accepted severity is required`);
    }

    if (!isText(exception.reason)) {
      throw new Error(`exception ${label}: the reason is required`);
    }

    if (
      !Array.isArray(exception.reevaluateWhen) ||
      exception.reevaluateWhen.length === 0 ||
      !exception.reevaluateWhen.every(isText)
    ) {
      throw new Error(`exception ${label}: the reevaluation conditions are required`);
    }

    if (
      !isText(exception.reference) ||
      !readReference(exception.reference).includes(exception.advisory)
    ) {
      throw new Error(`exception ${label}: the reference must mention the advisory`);
    }

    const key = `${exception.advisory} ${exception.package}@${exception.version}`;

    if (seen.has(key)) {
      throw new Error(`exception ${label}: duplicated`);
    }

    seen.add(key);
  }

  return exceptions;
}

function matches(exception, finding) {
  return (
    exception.advisory === finding.advisory &&
    exception.package === finding.package &&
    exception.version === finding.version &&
    exception.severity === finding.severity
  );
}

/** Separa los avisos en los que bloquean, los aceptados y los que solo se informan. */
export function evaluateAudit(findings, exceptions) {
  const result = { blocking: [], accepted: [], informative: [], unusedExceptions: [] };

  for (const finding of findings) {
    if (exceptions.some((exception) => matches(exception, finding))) {
      result.accepted.push(finding);
    } else if (BLOCKING.has(finding.severity)) {
      result.blocking.push(finding);
    } else {
      result.informative.push(finding);
    }
  }

  result.unusedExceptions = exceptions.filter(
    (exception) => !findings.some((finding) => matches(exception, finding)),
  );

  return result;
}
