import { API_BASE_URL } from './apiConfig.js'

export class ApiError extends Error {
  constructor(message, status = 0, details = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.details = details
  }
}

function getErrorMessage(data, status) {
  if (typeof data?.message === 'string') return data.message
  if (typeof data?.detail === 'string') return data.detail
  if (Array.isArray(data?.detail)) {
    return data.detail.map((error) => {
      const field = Array.isArray(error.loc) ? error.loc.slice(1).join('.') : ''
      return field ? `${field}: ${error.msg}` : error.msg
    }).join('; ')
  }
  return `SmartFlow API request failed (${status}).`
}

export async function apiRequest(path, options = {}) {
  const token = localStorage.getItem('smartflow_access_token')
  const headers = {
    Accept: 'application/json',
    ...(!(options.body instanceof FormData) && options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  }
  let response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers })
  } catch (error) {
    throw new ApiError('Unable to reach the SmartFlow API.', 0, error)
  }
  const text = await response.text()
  let data = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }
  if (!response.ok) {
    throw new ApiError(getErrorMessage(data, response.status), response.status, data)
  }
  return data
}

