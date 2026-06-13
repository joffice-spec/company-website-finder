import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Company Website Finder',
  description: 'Upload a list of company names and find their official websites automatically.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full antialiased">{children}</body>
    </html>
  );
}
