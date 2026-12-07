// Where the speed test sends its traffic.
//
// By default NetNeedle uses Cloudflare's public speed endpoints, which work
// from any website or app with no setup. Before a store launch, consider
// deploying your own copy of server/worker.js and pointing these at it
// (see docs/PUBLISHING.md, "Test server").
export default {
  downURL: 'https://speed.cloudflare.com/__down',
  upURL: 'https://speed.cloudflare.com/__up',
  providerName: 'Cloudflare',
};
