import { Link, Navigate } from 'react-router-dom';
import { FilePenLine, FilePlus2, Upload } from 'lucide-react';
import { useResumes } from '@/lib/queries';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';
import { NewResumeDialog } from '@/components/resume/NewResumeDialog';
import { FullPageSpinner } from '@/components/layout/Guards';

/** "Resume Builder" in the sidebar: opens the most recently edited resume, or offers to create one. */
export default function BuilderEntry() {
  const resumes = useResumes();
  if (resumes.isLoading) return <FullPageSpinner />;
  const latest = [...(resumes.data ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (latest) return <Navigate to={`/resumes/${latest.id}/edit`} replace />;
  return (
    <div>
      <PageHeader eyebrow="Resume Builder" title="Build your resume" description="Every section — experience, internships, projects, research, hackathons, open source, leadership and more — can be added, reordered, hidden and edited." />
      <EmptyState
        icon={FilePenLine}
        title="No resume yet"
        description="Create a resume from scratch or import the one you already have."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <NewResumeDialog trigger={<Button><FilePlus2 /> Create resume</Button>} />
            <Button variant="outline" asChild><Link to="/resumes/import"><Upload /> Import resume</Link></Button>
          </div>
        }
      />
    </div>
  );
}
