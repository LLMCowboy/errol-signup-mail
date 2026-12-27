import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // Email templates are markdown files read at request time. Make sure the
  // serverless bundles carry them.
  outputFileTracingIncludes: {
    '/api/**': ['./content/**/*'],
    '/**': ['./content/**/*'],
  },
}

export default nextConfig
