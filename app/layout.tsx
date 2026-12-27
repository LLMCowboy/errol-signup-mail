import type { Metadata } from 'next'
import { site } from '@/config/site'
import './globals.css'

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: site.name(),
    description: 'Sign up and the details come to you straight away.',
    robots: { index: false, follow: false },
  }
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
