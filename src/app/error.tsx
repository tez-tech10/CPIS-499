"use client";
import Link from 'next/link';
import {Button} from '@/components/ui/button';
export default function ErrorPage({reset}:{reset:()=>void}){return <main className="min-h-screen grid place-items-center p-6"><div className="space-y-4 text-center"><h1 className="text-2xl font-bold">Something went wrong</h1><p>Try again, or return to the feed.</p><Button onClick={reset}>Try again</Button><Button asChild variant="ghost"><Link href="/feed">Open feed</Link></Button></div></main>;}
