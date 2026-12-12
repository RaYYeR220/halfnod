export const REPO = 'https://github.com/RaYYeR220/halfnod';
/** The extension is a zip on GitHub Releases. */
export const RELEASES = `${REPO}/releases/latest`;
export const ISSUES = `${REPO}/issues`;
/** A file in the repository, on GitHub. */
export const repoFile = (path: string): string => `${REPO}/blob/main/${path}`;
