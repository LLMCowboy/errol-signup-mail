import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // Email templates are markdown files read at request time. Make sure the
  // serverless bundles carry them.
  outputFileTracingIncludes: {
    '/api/**': ['./content/**/*'],
    '/**': ['./content/**/*'],
  },
  async redirects() {
    // The OS and its sign-in are one address.
    return [{ source: '/login', destination: '/os', permanent: false }]
  },
}

export default nextConfig
