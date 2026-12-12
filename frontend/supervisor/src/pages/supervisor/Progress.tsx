import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { SupervisorTopBar } from '../../components/supervisor/SupervisorTopBar'
import { MilestoneTracker } from '../../components/supervisor/progress/MilestoneTracker'
import { ProgressEvidencePanel } from '../../components/supervisor/progress/ProgressEvidencePanel'
import { ProgressHeroCard } from '../../components/supervisor/progress/ProgressHeroCard'
import { ProgressOverviewPanel } from '../../components/supervisor/progress/ProgressOverviewPanel'
import { ProgressProjectList } from '../../components/supervisor/progress/ProgressProjectList'
import { ProjectStudentsPanel } from '../../components/supervisor/progress/ProjectStudentsPanel'
import { SupervisorNotePanel } from '../../components/supervisor/progress/SupervisorNotePanel'
import { progressProjects as demoProjects, type ProjectProgress } from '../../data/supervisor/progressMockData'
import { useI18n } from '../../i18n/i18nContext'
import { apiMode, webClient } from '../../../../../shared/auth/web-session'
import { currentProjectTerm } from '../../../../../shared/project-work/semesters'
import { useSupervisedProjects } from '../../../../../shared/project-work/useSupervisedProjects'
import { liveProgressEntry } from '../../../../../shared/learning-hub/supervision'
import { useSupervisedLearningPlans } from '../../../../../shared/learning-hub/useSupervisedLearningPlans'

/** API mode: authorized supervised projects and approved Learning Hub plans replace the demo entries. */
function useProgressProjects(): { projects: ProjectProgress[]; loading: boolean; failed: boolean } {
  const live = apiMode(import.meta.env)
  const client = webClient(import.meta.env)
  const { language } = useI18n()
  const supervised = useSupervisedProjects(client, live ? client.account?.id : undefined)
  const { plans } = useSupervisedLearningPlans(client, live)
  if (!live) return { projects: demoProjects, loading: false, failed: false }
  return {
    projects: supervised.projects
      .filter((project) => currentProjectTerm(project))
      .map((project) => liveProgressEntry(project, plans[project.id], language === 'ar')),
    loading: supervised.loading,
    failed: !!supervised.failed,
  }
}

export function Progress() {
  const { t, language } = useI18n()
  const { projects: progressProjects, loading, failed } = useProgressProjects()
  // `?project=CODE` (used by notifications) preselects a project.
  const [searchParams, setSearchParams] = useSearchParams()
  const [selectedCode, setSelectedCode] = useState(() => searchParams.get('project') ?? '')
  const requestedProject = searchParams.get('project')
  const project =
    progressProjects.find((item) => item.code === (requestedProject ?? selectedCode)) ??
    progressProjects[0]
  const selectProject = (code: string) => {
    setSelectedCode(code)
    if (searchParams.has('project'))
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current)
          next.delete('project')
          return next
        },
        { replace: true },
      )
  }

  if (!project)
    return (
      <div className="progress-page">
        <header className="progress-page-header">
          <h1>{t('progress.title')}</h1>
          <SupervisorTopBar />
        </header>
        <p role={failed ? 'alert' : 'status'}>
          {loading
            ? language === 'ar' ? 'جارٍ تحميل المشاريع…' : 'Loading projects…'
            : failed
              ? language === 'ar' ? 'تعذّر تحميل المشاريع.' : 'Could not load projects.'
              : language === 'ar' ? 'لا توجد مشاريع حالية مُشرف عليها.' : 'No current supervised projects.'}
        </p>
      </div>
    )

  return (
    <div className="progress-page">
      <header className="progress-page-header">
        <h1>{t('progress.title')}</h1>
        <SupervisorTopBar />
      </header>

      <div className="progress-layout">
        <ProgressProjectList
          projects={progressProjects}
          selectedCode={project.code}
          onSelect={selectProject}
        />

        <div className="progress-main-column">
          <ProgressHeroCard project={project} />
          <ProgressOverviewPanel project={project} />
          <MilestoneTracker currentStage={project.milestoneStage} />
        </div>

        <aside
          className="progress-side-column"
          aria-label={t('progress.detailsAria', { code: project.code })}
        >
          <ProjectStudentsPanel students={project.students} />
          <ProgressEvidencePanel project={project} />
          <SupervisorNotePanel key={project.code} note={project.note} projectCode={project.code} />
        </aside>
      </div>
    </div>
  )
}
