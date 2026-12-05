/** `content://…/tree/primary%3ABackups%2FAvchetan` → `Backups/Avchetan`, for Your data. */
export function folderName(uri: string): string {
  const tree = uri.split('/tree/')[1]?.split('/')[0];
  if (!tree) return uri;
  let decoded: string;
  try {
    decoded = decodeURIComponent(tree);
  } catch {
    // A name that isn't valid percent-encoding is shown as it is.
    return tree;
  }
  // `primary:Documents` or `1A2B-3C4D:Backups`: the storage, then the folder in it.
  const colon = decoded.indexOf(':');
  return decoded.slice(colon + 1) || decoded;
}
