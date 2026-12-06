/**
 * Hermes can't compile `import(x)` with a computed name, which zip.js (encrypted exports) keeps
 * for loading compression codecs from a URL. The phone never gives it one, so in zip.js such a
 * call becomes a rejected promise; `import('a-name')` elsewhere is left to Metro.
 */
function noComputedImportInZipJs({ types: t }) {
  return {
    visitor: {
      CallExpression(path, state) {
        if (path.node.callee.type !== 'Import') return;
        if (!/[\\/]@zip\.js[\\/]/.test(state.filename ?? '')) return;
        if (t.isStringLiteral(path.node.arguments[0])) return;
        const error = t.newExpression(t.identifier('Error'), [
          t.stringLiteral('Loading code at run time is not available in this app'),
        ]);
        path.replaceWith(
          t.callExpression(t.memberExpression(t.identifier('Promise'), t.identifier('reject')), [
            error,
          ]),
        );
      },
    },
  };
}

module.exports = (api) => {
  api.cache(true);
  return {
    presets: [['babel-preset-expo', { jsxImportSource: 'nativewind' }], 'nativewind/babel'],
    plugins: [noComputedImportInZipJs],
  };
};
