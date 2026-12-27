import { apiRequest } from './apiClient.js'

export const cameraService = {
  uploadVideo({ file, cityId, direction, laneCount, laneCapacity, laneRegions }) {
    const form = new FormData()
    form.append('file', file)
    form.append('cityId', cityId)
    form.append('direction', direction)
    form.append('laneCount', String(laneCount))
    form.append('laneCapacity', String(laneCapacity))
    if (laneRegions) form.append('laneRegions', JSON.stringify(laneRegions))
    return apiRequest('/api/detections/camera/upload', { method: 'POST', body: form })
  },
  getJobs() {
    return apiRequest('/api/detections/camera/jobs')
  },
  getJob(jobId) {
    return apiRequest(`/api/detections/camera/jobs/${encodeURIComponent(jobId)}`)
  },
  start(jobId) {
    return apiRequest(`/api/detections/camera/jobs/${encodeURIComponent(jobId)}/start`, { method: 'POST' })
  },
  pause(jobId) {
    return apiRequest(`/api/detections/camera/jobs/${encodeURIComponent(jobId)}/pause`, { method: 'POST' })
  },
  resume(jobId) {
    return apiRequest(`/api/detections/camera/jobs/${encodeURIComponent(jobId)}/resume`, { method: 'POST' })
  },
  stop(jobId) {
    return apiRequest(`/api/detections/camera/jobs/${encodeURIComponent(jobId)}/stop`, { method: 'POST' })
  },
  processedVideoUrl(jobId) {
    return `${(import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '')}/api/detections/camera/jobs/${encodeURIComponent(jobId)}/video`
  },
  liveFrameUrl(jobId) {
    return `${(import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '')}/api/detections/camera/jobs/${encodeURIComponent(jobId)}/live`
  },
}
