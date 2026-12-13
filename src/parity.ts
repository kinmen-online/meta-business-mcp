export type ParityStatus = "pass" | "diff" | "missing" | "definition_diff";

export interface ParityCheck {
  field: string;
  official: unknown;
  actual: unknown;
  status: ParityStatus;
  note?: string;
}

function getPath(value: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((current, key) => {
    if (current && typeof current === "object" && key in current) {
      return (current as Record<string, unknown>)[key];
    }
    return undefined;
  }, value);
}

export function compareField(
  field: string,
  official: unknown,
  actual: unknown,
  tolerance = 0,
): ParityCheck {
  if (official === undefined || actual === undefined) {
    return { field, official, actual, status: "missing" };
  }
  if (typeof official === "number" && typeof actual === "number") {
    const diff = Math.abs(official - actual);
    return {
      field,
      official,
      actual,
      status: diff <= tolerance ? "pass" : "diff",
      ...(diff === 0 ? {} : { note: `diff=${actual - official}` }),
    };
  }
  return {
    field,
    official,
    actual,
    status: official === actual ? "pass" : "diff",
  };
}

export function compareOverview(official: unknown, actual: unknown): ParityCheck[] {
  return [
    compareField(
      "instagram.username",
      getPath(official, "instagram.username"),
      getPath(actual, "instagram.username"),
    ),
    compareField(
      "instagram.followers_count",
      getPath(official, "instagram.followers"),
      getPath(actual, "instagram.followers_count"),
      5,
    ),
    compareField(
      "instagram.media_count",
      getPath(official, "instagram.media_count"),
      getPath(actual, "instagram.media_count"),
      1,
    ),
    compareField(
      "facebook.name",
      getPath(official, "facebook.name"),
      getPath(actual, "facebook.name"),
    ),
    compareField(
      "facebook.followers_count",
      getPath(official, "facebook.followers"),
      getPath(actual, "facebook.followers_count"),
      5,
    ),
  ];
}

export function parityPassed(checks: ParityCheck[]): boolean {
  return checks.every((check) => check.status === "pass");
}
