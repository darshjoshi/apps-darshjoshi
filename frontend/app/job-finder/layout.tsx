import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Job Search X-Ray | Apps Dashboard",
  description: "See live openings at your target companies, and search Greenhouse, Lever, Workday and other hiring platforms through Google.",
  openGraph: {
    type: 'website',
    title: 'Job Search X-Ray | Apps Dashboard',
    description: 'See live openings at your target companies, and search Greenhouse, Lever, Workday and other hiring platforms through Google.',
    url: 'https://apps.darshjoshi.com/job-finder',
    images: [
      {
        url: '/api/og?title=Job Search X-Ray&description=Live openings and smarter Google searches for job seekers',
        width: 1200,
        height: 630,
        alt: 'Job Search X-Ray - Apps Dashboard',
        type: 'image/png',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Job Search X-Ray | Apps Dashboard',
    description: 'See live openings at your target companies, and search Greenhouse, Lever, Workday and other hiring platforms through Google.',
    creator: '@darshjoshii',
    images: ['/api/og?title=Job Search X-Ray&description=Live openings and smarter Google searches for job seekers'],
  },
};

export default function JobFinderLayout({ children }: { children: React.ReactNode }) {
  return children;
}
