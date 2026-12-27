import { useEffect, useMemo, useState } from 'react'
import Icon from '../components/Icon.jsx'
import PageFrame, { PagePanel, PageAction } from '../components/PageFrame.jsx'
import { useCity } from '../contexts/CityContext.jsx'
import { useTrafficSimulation } from './TrafficSimulator.jsx'
import { cameraService } from '../services/cameraService.js'
import './AiCameraMonitoring.css'

const DIRECTIONS = ['North', 'South', 'East', 'West']

function countLabel(counts, key) {
  return counts?.[key] ?? 0
}

export default function AiCameraMonitoring() {
  const { city } = useCity()
  const { dispatch } = useTrafficSimulation()
  const [direction, setDirection] = useState('North')
  const [laneCount, setLaneCount] = useState(3)
  const [laneCapacity, setLaneCapacity] = useState(12)
  const [file, setFile] = useState(null)
  const [jobs, setJobs] = useState([])
  const [selectedJobId, setSelectedJobId] = useState('')
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    let active = true
    async function refresh() {
      try {
        const result = await cameraService.getJobs()
        if (!active) return
        setJobs(result.jobs ?? [])
        const densityByDirection = {}
        for (const job of result.jobs ?? []) {
          if (job.cityId === city.id && job.status !== 'ready') {
            densityByDirection[job.direction] = job.densityPercent
          }
        }
        if (Object.keys(densityByDirection).length) {
          dispatch({ type: 'SET_CAMERA_DENSITIES', densities: densityByDirection })
        }
      } catch (requestError) {
        if (active) setError(requestError.message)
      }
    }
    refresh()
    const timer = window.setInterval(refresh, 1500)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [city.id, dispatch])

  const selectedJob = useMemo(
    () => jobs.find((job) => job.jobId === selectedJobId) ?? jobs.find((job) => job.direction === direction) ?? null,
    [jobs, selectedJobId, direction],
  )

  async function uploadVideo() {
    if (!file) {
      setError('Select an MP4 traffic video first.')
      return
    }
    setUploading(true)
    setError('')
    try {
      const laneRegions = Array.from({ length: laneCount }, (_, index) => ({
        start: index / laneCount,
        end: (index + 1) / laneCount,
      }))
      const job = await cameraService.uploadVideo({ file, cityId: city.id, direction, laneCount, laneCapacity, laneRegions })
      setJobs((current) => [job, ...current.filter((item) => item.jobId !== job.jobId)])
      setSelectedJobId(job.jobId)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setUploading(false)
    }
  }

  async function control(action) {
    if (!selectedJob) return
    setError('')
    try {
      let result
      if (action === 'start') result = await cameraService.start(selectedJob.jobId)
      if (action === 'pause') result = await cameraService.pause(selectedJob.jobId)
      if (action === 'resume') result = await cameraService.resume(selectedJob.jobId)
      if (action === 'stop') result = await cameraService.stop(selectedJob.jobId)
      if (result) setJobs((current) => current.map((job) => job.jobId === result.jobId ? result : job))
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  return (
    <PageFrame
      eyebrow="COMPUTER VISION · CPU"
      title="AI camera monitoring"
      description="Upload MP4 traffic feeds for YOLOv8n vehicle detection and ByteTrack tracking."
    >
      <section className="camera-monitor-layout">
        <PagePanel eyebrow="VIDEO INPUT" title="Camera feed configuration" className="camera-config-panel">
          <div className="camera-direction-list" role="radiogroup" aria-label="Camera direction">
            {DIRECTIONS.map((item) => (
              <button type="button" key={item} role="radio" aria-checked={direction === item} className={direction === item ? 'selected' : ''} onClick={() => setDirection(item)}>
                {item}
              </button>
            ))}
          </div>
          <label className="camera-file-field">
            <span>MP4 traffic video</span>
            <input type="file" accept="video/mp4,.mp4" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          </label>
          <label className="camera-lane-field">
            <span>Lane count</span>
            <select value={laneCount} onChange={(event) => setLaneCount(Number(event.target.value))}>
              {[1, 2, 3, 4, 5, 6].map((count) => <option key={count} value={count}>{count} lanes</option>)}
            </select>
          </label>
          <label className="camera-lane-field">
            <span>Lane capacity</span>
            <input type="number" min="1" max="100" value={laneCapacity} onChange={(event) => setLaneCapacity(Math.max(1, Number(event.target.value) || 1))} />
          </label>
          {error && <p className="camera-error" role="alert">{error}</p>}
          <div className="camera-upload-actions">
            <PageAction icon="arrow" onClick={uploadVideo} disabled={uploading}>{uploading ? 'Uploading…' : 'Upload camera feed'}</PageAction>
          </div>
          <div className="camera-feed-list">
            {jobs.filter((job) => job.cityId === city.id).map((job) => (
              <button type="button" key={job.jobId} className={selectedJob?.jobId === job.jobId ? 'selected' : ''} onClick={() => setSelectedJobId(job.jobId)}>
                <span><strong>{job.direction}</strong><small>{job.originalName}</small></span>
                <b className={`camera-status status-${job.status}`}>{job.status}</b>
              </button>
            ))}
            {!jobs.some((job) => job.cityId === city.id) && <div className="camera-feed-empty">Upload one traffic video to start testing.</div>}
          </div>
        </PagePanel>

        <PagePanel eyebrow="BYTE TRACK OUTPUT" title={selectedJob ? `${selectedJob.direction} processed feed` : 'Processed feed'} className="camera-video-panel">
          {selectedJob ? (
            <>
              <div className="camera-video-shell">
                {selectedJob.status === 'processing' || selectedJob.status === 'paused'
                  ? <img className="camera-live-frame" src={cameraService.liveFrameUrl(selectedJob.jobId)} alt={`${selectedJob.direction} live annotated traffic`} />
                  : selectedJob.status === 'completed'
                    ? <video key={selectedJob.jobId} controls playsInline preload="metadata" src={cameraService.processedVideoUrl(selectedJob.jobId)} />
                    : <div className="camera-video-placeholder"><Icon name="video" size={30} /><strong>{selectedJob.status === 'ready' ? 'Ready to start' : 'Processed feed'}</strong><span>{selectedJob.progress}% complete</span></div>}
              </div>
              <div className="camera-progress"><span style={{ width: `${selectedJob.progress ?? 0}%` }} /></div>
              <div className="camera-process-controls">
                <button type="button" onClick={() => control('start')} disabled={selectedJob.status === 'processing' || selectedJob.status === 'paused'}>Start</button>
                <button type="button" onClick={() => control('pause')} disabled={selectedJob.status !== 'processing'}>Pause</button>
                <button type="button" onClick={() => control('resume')} disabled={selectedJob.status !== 'paused'}>Resume</button>
                <button type="button" className="danger" onClick={() => control('stop')} disabled={selectedJob.status === 'completed' || selectedJob.status === 'stopped'}>Stop</button>
              </div>
              {selectedJob.error && <p className="camera-error">{selectedJob.error}</p>}
            </>
          ) : (
            <div className="camera-video-placeholder"><Icon name="video" size={30} /><strong>No camera feed selected</strong><span>Upload an MP4 to begin</span></div>
          )}
        </PagePanel>
      </section>

      <section className="camera-results-grid">
        <PagePanel eyebrow="DETECTION SUMMARY" title="Vehicle counts">
          {selectedJob ? (
            <>
              <div className="camera-total-count"><strong>{selectedJob.totalCount}</strong><span>Tracked vehicles</span></div>
              <div className="camera-count-list">
                {[
                  ['cars', 'Cars'],
                  ['motorcycles', 'Motorcycles'],
                  ['buses', 'Buses'],
                  ['trucks', 'Trucks'],
                  ['bicycles', 'Bicycles'],
                ].map(([key, label]) => <div key={key}><span>{label}</span><strong>{countLabel(selectedJob.counts, key)}</strong></div>)}
              </div>
              <div className="camera-current-count">Current visible <strong>{selectedJob.currentVisibleVehicles ?? 0}</strong></div>
              <div className="camera-confidence">Average confidence <strong>{selectedJob.confidenceAvg ? `${Math.round(selectedJob.confidenceAvg * 100)}%` : '—'}</strong></div>
            </>
          ) : <div className="camera-feed-empty">Counts appear after processing begins.</div>}
        </PagePanel>

        <PagePanel eyebrow="LANE ANALYSIS" title="Traffic density">
          {selectedJob?.laneDensities?.length ? (
            <div className="camera-lane-list">
              {selectedJob.laneDensities.map((lane) => (
                <div className="camera-lane-row" key={lane.lane}>
                  <span><strong>Lane {lane.lane}</strong><small>{lane.vehicleCount} vehicles</small></span>
                  <div className="camera-lane-bar"><i style={{ width: `${lane.densityPercent}%` }} /></div>
                  <b>{lane.densityPercent}%</b>
                </div>
              ))}
            </div>
          ) : <div className="camera-feed-empty">Lane density appears while frames are processed.</div>}
          {selectedJob && (
            <div className="camera-density-summary">
              <span><small>Average density</small><strong>{selectedJob.averageDensityPercent ?? 0}%</strong></span>
              <span><small>Peak density</small><strong>{selectedJob.peakDensityPercent ?? 0}%</strong></span>
              {selectedJob.averageLaneDensities?.map((lane) => (
                <span key={lane.lane}><small>Lane {lane.lane} average</small><strong>{lane.averageDensityPercent}%</strong></span>
              ))}
              {selectedJob.peakLaneDensities?.map((lane) => (
                <span key={lane.lane}><small>Lane {lane.lane} peak</small><strong>{lane.peakDensityPercent}%</strong></span>
              ))}
            </div>
          )}
          {selectedJob && <div className="camera-signal-sync"><span className="tiny-dot dot-green" /><span><strong>Adaptive signal sync</strong><small>{selectedJob.direction} density: {selectedJob.densityPercent}%</small></span></div>}
        </PagePanel>
      </section>
    </PageFrame>
  )
}
