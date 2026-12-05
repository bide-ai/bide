import { defineConfig } from 'vitepress'

// The site shell lives here; page content is sourced from the repo's docs/ tree.
export default defineConfig({
  srcExclude: ['README.md', 'CONTEXT.md', 'design/**'],
  cleanUrls: true,
  // The docs are authored to be read on GitHub, so they link to source files and docs/design/**
  // with repo-relative paths. sync-docs.mjs rewrites those to github.com URLs in the synced copies,
  // so the dead-link check is on: any link left broken is a real docs bug.
  lang: 'en-US',
  title: 'bide',
  description: 'A Go framework for AI agents that move money: risky calls approved, every action recorded and verifiable.',
  sitemap: { hostname: 'https://bide-ai.com' },
  head: [
    ['link', { rel: 'icon', href: '/favicon.png' }],
    ['meta', { name: 'theme-color', content: '#E8A33D' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:title', content: 'bide: durable, accountable AI agents in Go' }],
    ['meta', { property: 'og:description', content: 'A Go framework for AI agents that move money: risky calls approved, every action recorded and verifiable.' }],
    ['meta', { property: 'og:url', content: 'https://bide-ai.com' }],
    ['meta', { property: 'og:image', content: 'https://bide-ai.com/bide-social.png' }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
  ],
  themeConfig: {
    logo: '/favicon.png',
    siteTitle: 'bide',
    // Four entries, two of them menus: nine flat links did not fit between 768px (where VitePress
    // stops using the hamburger) and about 1100px, and the bar was clipped on every docs page.
    nav: [
      { text: 'Get started', link: '/getting-started' },
      {
        text: 'Learn',
        items: [
          { text: 'Tour', link: '/tour' },
          { text: 'Concepts', link: '/CONCEPTS' },
          { text: 'Recipes', link: '/recipes/' },
          { text: 'Guides', link: '/guides/plan-flows' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'CLI reference', link: '/reference/cli' },
          { text: 'Proofs', link: '/formal-verification' },
          { text: 'Trust', link: '/trust/threat-model' },
        ],
      },
      { text: 'Blog', link: '/blog/' },
    ],
    // The order of the product: start, build, inspect, prove; then the reference and the proofs.
    sidebar: [
      {
        text: 'Start here',
        items: [
          { text: 'Getting started', link: '/getting-started' },
          { text: 'A tour of bide', link: '/tour' },
          { text: 'Concepts', link: '/CONCEPTS' },
          { text: 'Architecture', link: '/ARCHITECTURE' },
          { text: 'The guarantee', link: '/GUARANTEE' },
          { text: 'Known limitations', link: '/KNOWN-LIMITATIONS' },
          { text: 'Changelog', link: '/CHANGELOG' },
          { text: 'Roadmap', link: '/ROADMAP' },
        ],
      },
      {
        text: 'Recipes',
        collapsed: false,
        items: [
          { text: 'All recipes', link: '/recipes/' },
          { text: 'Refund with 2-of-3 approval', link: '/recipes/refund-approval' },
          { text: 'Invoice approval', link: '/recipes/invoice-approval' },
          { text: 'Support ticket triage', link: '/recipes/ticket-triage' },
          { text: 'Update a record safely', link: '/recipes/customer-record' },
          { text: 'Ambient agent', link: '/recipes/ambient-agent' },
          { text: 'Get notified', link: '/recipes/notify-human' },
        ],
      },
      {
        text: 'Guides / Build',
        collapsed: false,
        items: [
          { text: 'Plan flows', link: '/guides/plan-flows' },
          { text: 'Durable steps', link: '/guides/durable-steps' },
          { text: 'Reliability', link: '/guides/reliability' },
          { text: 'Postgres store', link: '/guides/postgres' },
          { text: 'Signals and ambient', link: '/guides/signals' },
          { text: 'Models', link: '/guides/models' },
          { text: 'MCP', link: '/guides/mcp' },
          { text: 'Messaging', link: '/guides/messaging' },
          { text: 'RAG and memory', link: '/guides/rag-memory' },
          { text: 'Observability', link: '/guides/observability' },
        ],
      },
      {
        text: 'Guides / Inspect',
        collapsed: false,
        items: [
          { text: 'Run viewer', link: '/guides/run-viewer' },
          { text: 'Flow editor', link: '/guides/flow-editor' },
          { text: 'Themes', link: '/guides/themes' },
          { text: 'Debugging and recovery', link: '/guides/debugging' },
        ],
      },
      {
        text: 'Guides / Prove and govern',
        collapsed: false,
        items: [
          { text: 'Audit', link: '/guides/audit' },
          { text: 'Human approval (HITL)', link: '/guides/hitl-approval' },
          { text: 'Certificate-bound approvers', link: '/guides/certificate-approvers' },
          { text: 'SSO certificates', link: '/guides/sso-certificates' },
          { text: 'Notifications', link: '/guides/notifications' },
          { text: 'Security model', link: '/guides/security-model' },
          { text: 'Key custody (HSM, KMS)', link: '/guides/key-custody' },
          { text: 'Delegation', link: '/guides/delegation' },
          { text: 'Governance', link: '/guides/governance' },
          { text: 'Quorum', link: '/guides/quorum' },
          { text: 'Kill switch', link: '/guides/kill-switch' },
          { text: 'Anchoring (S3)', link: '/guides/anchoring' },
          { text: 'Anchoring (Google Cloud Storage)', link: '/guides/anchoring-gcs' },
        ],
      },
      {
        text: 'Trust',
        collapsed: false,
        items: [
          { text: 'Threat model', link: '/trust/threat-model' },
          { text: 'Stability and support', link: '/trust/stability' },
          { text: 'Comparison', link: '/trust/comparison' },
          { text: 'Control mapping', link: '/trust/control-mapping' },
          { text: 'Operations guidance', link: '/trust/operations' },
          { text: 'Retention and archiving', link: '/guides/retention' },
          { text: 'Verifying releases', link: '/trust/verify-releases' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'CLI reference', link: '/reference/cli' },
          { text: 'bide-hsm reference', link: '/reference/bide-hsm' },
          { text: 'SDK API reference', link: '/reference/api/' },
          { text: 'Extension points', link: '/reference/extension-points' },
          { text: 'Module structure', link: '/reference/module-structure' },
          { text: 'pkg.go.dev', link: 'https://pkg.go.dev/github.com/bide-ai/bide/agent' },
        ],
      },
      {
        text: 'Proofs',
        items: [
          { text: 'Formal verification', link: '/formal-verification' },
          { text: 'How bide is verified', link: '/testing/verification' },
          { text: 'Testing', link: '/testing/testing' },
        ],
      },
    ],
    socialLinks: [{ icon: 'github', link: 'https://github.com/bide-ai/bide' }],
    search: { provider: 'local' },
    editLink: {
      // Pages are synced from docs/, except the changelog (the repo root) and the homepage (this
      // directory).
      pattern: ({ filePath }) =>
        filePath === 'CHANGELOG.md'
          ? 'https://github.com/bide-ai/bide/edit/main/CHANGELOG.md'
          : filePath === 'index.md'
            ? 'https://github.com/bide-ai/bide/edit/main/docs-site/index.md'
            : `https://github.com/bide-ai/bide/edit/main/docs/${filePath}`,
      text: 'Edit this page on GitHub',
    },
    footer: {
      message: 'Apache-2.0 licensed.',
      copyright: 'Copyright 2026 Dayna Blackwell / bide-ai',
    },
  },
})
