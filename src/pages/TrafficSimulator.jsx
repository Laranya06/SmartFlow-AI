import { createContext, useContext, useEffect, useReducer } from 'react'
import { useCity } from '../contexts/CityContext.jsx'
import { DEFAULT_CITY_ID, formatIndianTime, INDIAN_CITIES } from '../data/indianCities.js'
import {
  advanceRoadTraffic,
  createInitialRoadVehicles,
  createRoadNetwork,
  createRoadVehicle,
  deriveRoadNetwork,
  directionCapacity,
  findConnectedRoute,
  isRoadDirectionOpen,
  rerouteVehiclesForRoadClosure,
  roadDirectionId,
  summarizeRoadNetwork,
} from '../data/roadNetworkSimulation.js'
import '../TrafficSimulator.css'

const DIRECTIONS = ['North', 'East', 'South', 'West']
const MIN_GREEN = 8
const MAX_GREEN = 28
const FIXED_GREEN = 15
const YELLOW_SECONDS = 3
const ALL_RED_SECONDS = 2
const AMBULANCE_GREEN = 12
const DEFAULT_AMBULANCE_DESTINATION = 'F'
const DEFAULT_AMBULANCE_SPEED = 45
const TIMER_INTERVAL_MS = 50
const STOP_LINE_PROGRESS = 0.24
const EXIT_LINE_PROGRESS = 0.72
const VEHICLE_SPACING = 0.08
const VEHICLE_SPEED_PER_SECOND = 0.16
const VEHICLE_CLEARANCE_SECONDS = 3
const AMBULANCE_SPEED_PER_SECOND = 0.2

const TrafficSimulationContext = createContext(null)
const VEHICLE_TYPES = ['car', 'motorcycle', 'scooter', 'auto-rickshaw', 'e-rickshaw', 'bus']
const DRIVER_PROFILES = [
  { id: 'driver-aarav', name: 'Aarav Sharma', roadId: 'BE', origin: 'B', destination: 'F', positionPercent: 35, notificationRadiusKm: 1 },
  { id: 'driver-priya', name: 'Priya Verma', roadId: 'AB', origin: 'A', destination: 'F', positionPercent: 50, notificationRadiusKm: 1 },
  { id: 'driver-kabir', name: 'Kabir Khan', roadId: 'AD', origin: 'A', destination: 'D', positionPercent: 50, notificationRadiusKm: 1 },
]

function greenDuration(density) {
  return Math.min(MAX_GREEN, Math.max(MIN_GREEN, MIN_GREEN + Math.round((density / 100) * (MAX_GREEN - MIN_GREEN))))
}

function nowLabel() {
  return `${formatIndianTime()} IST`
}

function targetVehicleCount(density) {
  return Math.min(5, Math.max(0, Math.round(density / 12)))
}

function createVehicleQueues(densities, firstId = 1) {
  const queues = {}
  let nextVehicleId = firstId
  DIRECTIONS.forEach((direction, directionIndex) => {
    queues[direction] = Array.from({ length: targetVehicleCount(densities[direction]) }, (_, index) => {
      const id = nextVehicleId
      nextVehicleId += 1
      return {
        id,
        type: VEHICLE_TYPES[(directionIndex * 2 + index) % VEHICLE_TYPES.length],
        progress: STOP_LINE_PROGRESS - index * VEHICLE_SPACING,
        entered: false,
      }
    })
  })
  return { queues, nextVehicleId }
}

function advanceVehicleQueues(state, deltaSeconds) {
  const vehicleQueues = {}
  let nextVehicleId = state.nextVehicleId

  DIRECTIONS.forEach((direction, directionIndex) => {
    const canEnter = state.signalPhase === 'green' &&
      state.activeDirection === direction &&
      state.remainingTime > VEHICLE_CLEARANCE_SECONDS
    const vehicles = state.vehicleQueues[direction]
      .map((vehicle) => {
        if (!vehicle.entered && !canEnter) return vehicle
        const progress = Math.min(1, vehicle.progress + VEHICLE_SPEED_PER_SECOND * deltaSeconds)
        return {
          ...vehicle,
          progress,
          entered: vehicle.entered || progress > STOP_LINE_PROGRESS,
        }
      })
      .filter((vehicle) => vehicle.progress < 1)
    const waitingCount = vehicles.filter((vehicle) => !vehicle.entered).length
    const tailProgress = vehicles.length ? Math.min(...vehicles.map((vehicle) => vehicle.progress)) : 1

    if (waitingCount < targetVehicleCount(state.densities[direction]) && tailProgress > VEHICLE_SPACING) {
      vehicles.push({
        id: nextVehicleId,
        type: VEHICLE_TYPES[(directionIndex * 2 + nextVehicleId) % VEHICLE_TYPES.length],
        progress: 0,
        entered: false,
      })
      nextVehicleId += 1
    }
    vehicleQueues[direction] = vehicles.sort((left, right) => right.progress - left.progress)
  })

  return { ...state, vehicleQueues, nextVehicleId }
}

function advanceIntersectionAmbulance(state, deltaSeconds) {
  const ambulance = state.intersectionAmbulance
  if (!ambulance || ambulance.completed) return state
  const canEnter = state.signalPhase === 'green' && state.activeDirection === ambulance.direction
  if (!ambulance.entered && !canEnter) return state
  const progress = Math.min(1, ambulance.progress + AMBULANCE_SPEED_PER_SECOND * deltaSeconds)
  return {
    ...state,
    intersectionAmbulance: {
      ...ambulance,
      progress,
      entered: ambulance.entered || progress > STOP_LINE_PROGRESS,
      completed: progress >= 0.98,
    },
  }
}

function addLog(state, title, detail, type = 'system') {
  const entry = { id: state.nextLogId, time: nowLabel(), title, detail, type }
  return { ...state, nextLogId: state.nextLogId + 1, logs: [entry, ...state.logs].slice(0, 30) }
}

function cityRoute(cityId, start, destination, simulation) {
  return findConnectedRoute(start, destination, simulation, INDIAN_CITIES[cityId])
}

function ambulanceApproachForNode(fromNode, node, city) {
  if (node !== 'B') return null
  const approach = city.intersections[fromNode]
  const intersection = city.intersections[node]
  if (!approach || !intersection) return null
  const dx = intersection.x - approach.x
  const dy = intersection.y - approach.y
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx > 0 ? 'West' : dx < 0 ? 'East' : null
  }
  return dy > 0 ? 'North' : dy < 0 ? 'South' : null
}

function ambulanceApproachOnRoute(routeNodes, city, intersectionNode = 'B', startAt = 1) {
  for (let index = Math.max(1, startAt); index < routeNodes.length; index += 1) {
    if (routeNodes[index] !== intersectionNode) continue
    return ambulanceApproachForNode(routeNodes[index - 1], intersectionNode, city)
  }
  return null
}

function createAmbulanceJourney(state, action) {
  const originNode = action.originNode ?? 'B'
  const destinationNode = action.destinationNode ?? state.ambulanceDestination
  const route = cityRoute(state.cityId, originNode, destinationNode, state)
  if (!route) return null
  return {
    originNode,
    routeNodes: route.nodes,
    routeEdges: route.edges.map((edge) => edge.id),
    totalDistanceKm: route.distanceKm,
    progressKm: 0,
    destinationNode,
    speedKph: Math.max(20, Math.min(80, Number(action.speedKph ?? state.ambulanceSpeedKph))),
    direction: action.direction,
    routeBased: Boolean(action.routeBased),
    started: false,
    completed: false,
  }
}

function routePositionKm(route, distanceKm) {
  let traversedKm = 0
  for (let index = 0; index < route.edges.length; index += 1) {
    const edge = route.edges[index]
    if (distanceKm <= traversedKm + edge.distanceKm) {
      return {
        edgeIndex: index,
        edgeFraction: edge.distanceKm === 0 ? 0 : (distanceKm - traversedKm) / edge.distanceKm,
      }
    }
    traversedKm += edge.distanceKm
  }
  return { edgeIndex: route.edges.length - 1, edgeFraction: 1 }
}

function routeProgressAtEdge(route, edgeIndex, edgeFraction = 0) {
  return route.edges.slice(0, edgeIndex).reduce((total, edge) => total + edge.distanceKm, 0) +
    (route.edges[edgeIndex]?.distanceKm ?? 0) * edgeFraction
}

function driverMatch(state, driver) {
  const ambulanceEdges = state.ambulanceJourney?.routeEdges ?? []
  if (ambulanceEdges.includes(driver.roadId)) return { kind: 'current-road', edgeId: driver.roadId }
  const plan = cityRoute(state.cityId, driver.origin, driver.destination, state)
  const sharedEdge = plan?.edges.find((edge) => ambulanceEdges.includes(edge.id))
  return sharedEdge ? { kind: 'planned-route', edgeId: sharedEdge.id } : null
}

function driverProximity(state, driver) {
  const journey = state.ambulanceJourney
  if (!journey?.started || journey.completed) return null

  const city = INDIAN_CITIES[state.cityId]
  const ambulanceRoute = journey.routeEdges.map((id) => city.roadSegments.find((edge) => edge.id === id))
  const ambulancePoint = routePositionKm({ edges: ambulanceRoute }, journey.progressKm)
  const currentRoad = city.roadSegments.find((edge) => edge.id === driver.roadId)

  if (currentRoad) {
    const ambulanceEdgeIndex = journey.routeEdges.indexOf(currentRoad.id)
    if (ambulanceEdgeIndex >= 0) {
      const routeFrom = journey.routeNodes[ambulanceEdgeIndex]
      const canonicalFraction = routeFrom === currentRoad.from ? ambulancePoint.edgeFraction : 1 - ambulancePoint.edgeFraction
      const ambulanceRoadPositionKm = routeProgressAtEdge(
        { edges: ambulanceRoute },
        ambulanceEdgeIndex,
        canonicalFraction,
      )
      const driverFraction = driver.positionPercent / 100
      const driverRoadPositionKm = routeProgressAtEdge(
        { edges: ambulanceRoute },
        ambulanceEdgeIndex,
        routeFrom === currentRoad.from ? driverFraction : 1 - driverFraction,
      )
      const driverJourneyPositionKm = routeProgressAtEdge({ edges: ambulanceRoute }, ambulanceEdgeIndex) +
        (routeFrom === currentRoad.from ? driverFraction : 1 - driverFraction) * currentRoad.distanceKm
      return {
        matchType: 'current-road',
        edgeId: currentRoad.id,
        distanceKm: Math.abs(ambulanceRoadPositionKm - driverRoadPositionKm),
        passed: journey.progressKm >= driverJourneyPositionKm,
      }
    }
  }

  const plan = cityRoute(state.cityId, driver.origin, driver.destination, state)
  if (!plan) return null
  const driverRoadIndex = plan.edges.findIndex((edge) => edge.id === driver.roadId)
  const driverProgressKm = driverRoadIndex < 0
    ? 0
    : routeProgressAtEdge(plan, driverRoadIndex, driver.positionPercent / 100)
  let closest = null

  plan.edges.forEach((edge, planIndex) => {
    const ambulanceEdgeIndex = journey.routeEdges.indexOf(edge.id)
    if (ambulanceEdgeIndex < 0) return
    const ambulanceEdgeStartKm = routeProgressAtEdge({ edges: ambulanceRoute }, ambulanceEdgeIndex)
    const driverEdgeStartKm = routeProgressAtEdge(plan, planIndex)
    const ambulanceRouteFrom = journey.routeNodes[ambulanceEdgeIndex]
    const planRouteFrom = plan.nodes[planIndex]
    const ambulanceEntryKm = ambulanceRouteFrom === edge.from ? ambulanceEdgeStartKm : ambulanceEdgeStartKm + edge.distanceKm
    const driverEntryKm = planRouteFrom === edge.from ? driverEdgeStartKm : driverEdgeStartKm + edge.distanceKm
    const ambulanceToSharedRoadKm = Math.max(0, ambulanceEntryKm - journey.progressKm)
    const driverToSharedRoadKm = Math.max(0, driverEntryKm - driverProgressKm)
    const distanceKm = ambulanceToSharedRoadKm + driverToSharedRoadKm
    if (closest === null || distanceKm < closest.distanceKm) {
      closest = { matchType: 'planned-route', edgeId: edge.id, distanceKm, passed: false }
    }
  })

  if (closest) return closest
  if (state.proximityAlerts[driver.id]?.active && ambulancePoint.edgeIndex >= ambulanceRoute.length - 1) {
    return { matchType: 'planned-route', edgeId: '', distanceKm: 0, passed: true }
  }
  return null
}

function severityFor(distanceKm, notificationRadiusKm) {
  if (distanceKm <= 0.2) return 'immediate'
  if (distanceKm <= 0.5) return 'approaching'
  if (distanceKm <= notificationRadiusKm) return 'early'
  return null
}

function addNotification(state, notification) {
  const entry = {
    ...notification,
    id: state.nextNotificationId,
    time: nowLabel(),
  }
  return {
    ...state,
    nextNotificationId: state.nextNotificationId + 1,
    notifications: [entry, ...state.notifications].slice(0, 30),
  }
}

function refreshProximity(state) {
  const alerts = { ...state.proximityAlerts }
  let next = state
  const city = INDIAN_CITIES[state.cityId]

  state.drivers.forEach((driver) => {
    const previous = alerts[driver.id]
    if (!driver.enabled) {
      if (previous?.active) {
        alerts[driver.id] = { ...previous, active: false }
        next = addLog(next, `Emergency alert cleared · ${driver.name}`, 'The simulated driver location was disabled.', 'emergency')
      }
      return
    }

    const proximity = driverProximity(state, driver)
    if (!proximity || proximity.passed) {
      if (previous?.active) {
        const cleared = {
          ...previous,
          active: false,
          cleared: true,
          distanceKm: 0,
        }
        alerts[driver.id] = cleared
        const notification = {
          kind: 'clearance',
          title: 'Ambulance passed your location',
          detail: `${driver.name} · ${city.roadSegments.find((edge) => edge.id === driver.roadId)?.name ?? city.intersections.B.name}`,
          driverName: driver.name,
          severity: 'clear',
        }
        next = addNotification(next, notification)
        next = {
          ...next,
          latestEmergencyAnnouncement: {
            id: next.nextNotificationId - 1,
            type: 'clearance',
            driverName: driver.name,
            roadName: notification.detail.split(' · ')[1],
            direction: state.ambulanceJourney?.direction ?? state.activeDirection,
            distanceKm: 0,
            severity: 'clear',
          },
        }
        next = addLog(next, `Ambulance passed · ${driver.name}`, 'Proximity warning cleared; continue carefully and follow traffic signals.', 'emergency')
        next = {
          ...next,
          clearanceNotice: {
            driverName: driver.name,
            createdTick: next.ticks,
          },
        }
      } else if (proximity?.passed) {
        delete alerts[driver.id]
      }
      return
    }

    const severity = severityFor(proximity.distanceKm, driver.notificationRadiusKm)
    if (!severity) return
    const shouldNotify = !previous?.active || previous.severity !== severity
    const alert = {
      driverId: driver.id,
      driverName: driver.name,
      roadId: driver.roadId,
      edgeId: proximity.edgeId,
      matchType: proximity.matchType,
      severity,
      distanceKm: proximity.distanceKm,
      etaSeconds: Math.ceil((proximity.distanceKm / state.ambulanceJourney.speedKph) * 3600),
      direction: state.ambulanceJourney.direction,
      speedKph: state.ambulanceJourney.speedKph,
      active: true,
    }
    alerts[driver.id] = alert
    if (!shouldNotify) return

    const road = city.roadSegments.find((edge) => edge.id === (proximity.edgeId || driver.roadId))
    const severityLabel = severity === 'immediate' ? 'Immediate proximity warning' : severity === 'approaching' ? 'Approaching ambulance warning' : 'Early advisory'
    const detail = `${road?.name ?? city.intersections.B.name} · ${alert.direction} approach · ${Math.round(alert.distanceKm * 1000)} m · ${alert.etaSeconds}s ETA`
    const notification = {
      kind: 'road',
      title: `${severityLabel} · ${driver.name}`,
      detail,
      driverName: driver.name,
      roadName: road?.name ?? city.intersections.B.name,
      direction: alert.direction,
      distanceKm: alert.distanceKm,
      etaSeconds: alert.etaSeconds,
      severity,
    }
    next = addNotification(next, notification)
    next = {
      ...next,
      latestEmergencyAnnouncement: {
        id: next.nextNotificationId - 1,
        driverName: driver.name,
        roadName: road?.name ?? city.intersections.B.name,
        direction: alert.direction,
        distanceKm: alert.distanceKm,
        severity,
      },
    }
    next = addLog(next, `${severityLabel} sent · ${driver.name}`, detail, 'emergency')
  })

  return { ...next, proximityAlerts: alerts }
}

function matchingDriverNames(state) {
  return state.drivers.filter((driver) => driver.enabled && driverMatch(state, driver)).map((driver) => driver.name)
}

function driversAffectedByRoad(state, roadId) {
  return state.drivers.filter((driver) => {
    if (!driver.enabled) return false
    if (driver.roadId === roadId) return true
    const route = cityRoute(state.cityId, driver.origin, driver.destination, state)
    return route?.edges.some((edge) => edge.id === roadId) ?? false
  })
}

function chooseNextDirection(state) {
  const currentIndex = DIRECTIONS.indexOf(state.activeDirection)
  const candidates = Array.from({ length: DIRECTIONS.length - 1 }, (_, index) => DIRECTIONS[(currentIndex + index + 1) % DIRECTIONS.length])
  if (state.mode === 'fixed') return candidates[0]
  const overdue = candidates.filter((direction) => state.waitCycles[direction] >= 3)
  const pool = overdue.length ? overdue : candidates
  return pool.reduce((best, direction) => {
    const directionScore = state.densities[direction] + state.waitCycles[direction] * 22
    const bestScore = state.densities[best] + state.waitCycles[best] * 22
    return directionScore > bestScore ? direction : best
  }, pool[0])
}

const ROAD_SIGNAL_APPROACHES = {
  East: { roadId: 'BC', from: 'C', to: 'B' },
  South: { roadId: 'BE', from: 'E', to: 'B' },
  West: { roadId: 'AB', from: 'A', to: 'B' },
}

function signalDensitiesForRoads(manualDensities, roads) {
  const densities = { ...manualDensities }
  Object.entries(ROAD_SIGNAL_APPROACHES).forEach(([direction, approach]) => {
    const road = roads.find((segment) => segment.id === approach.roadId)
    if (!road) return
    const directionData = road.directions?.[roadDirectionId(approach.from, approach.to)]
    const roadDensity = directionData?.capacity
      ? Math.min(100, Math.round((directionData.vehicleCount / directionData.capacity) * 100))
      : road.density
    densities[direction] = Math.round((manualDensities[direction] + roadDensity) / 2)
  })
  return densities
}

function applyRoadNetworkState(state, roads, vehicles = state.roadVehicles) {
  const roadNetwork = deriveRoadNetwork(roads, vehicles, state.ambulanceJourney)
  const densities = signalDensitiesForRoads(state.manualDensities, roadNetwork)
  return {
    ...state,
    roadNetwork,
    roadVehicles: vehicles,
    densities,
    remainingTime: state.signalPhase === 'green' && state.mode === 'adaptive' &&
      !state.ambulanceGranted && !state.ambulancePending
      ? greenDuration(densities[state.activeDirection])
      : state.remainingTime,
  }
}

function logRoadSignalTiming(previous, next) {
  if (next.mode !== 'adaptive' || next.signalPhase !== 'green' ||
    next.remainingTime === previous.remainingTime) return next
  return addLog(next, 'Signal timing adjusted at Intersection B', `${next.activeDirection} green recalculated to ${next.remainingTime}s from connected road demand.`, 'decision')
}

function createInitialRoadTraffic(city, firstVehicleId = 1) {
  const roadNetwork = createRoadNetwork(city)
  const { vehicles, nextId } = createInitialRoadVehicles(city, roadNetwork, firstVehicleId)
  const updatedRoadNetwork = deriveRoadNetwork(roadNetwork, vehicles)
  return { roadNetwork: updatedRoadNetwork, roadVehicles: vehicles, nextRoadVehicleId: nextId }
}

function notifyRoadUpdate(state, road, title, detail, type = 'closure') {
  const notification = {
    kind: 'emergency',
    title,
    detail,
    severity: 'warning',
    roadName: road.name,
  }
  const next = addNotification(state, notification)
  return {
    ...next,
    roadAnnouncement: {
      id: next.nextNotificationId - 1,
      type,
      roadName: road.name,
      from: road.from,
      to: road.to,
      title,
      detail,
    },
  }
}

function updateRoadClosureAnalytics(state, divertedCount = 0) {
  if (!state.roadClosureAnalytics) return state
  const congested = state.roadNetwork.filter((road) => road.density >= 61).map((road) => road.id)
  return {
    ...state,
    roadClosureAnalytics: {
      ...state.roadClosureAnalytics,
      divertedVehicles: state.roadClosureAnalytics.divertedVehicles + divertedCount,
      affectedRoadIds: [...new Set([...state.roadClosureAnalytics.affectedRoadIds, ...congested])],
      after: summarizeRoadNetwork(state.roadNetwork),
    },
  }
}

function replaceVehicleRouteAfterClosure(state, roadId, roadNetwork) {
  const city = INDIAN_CITIES[state.cityId]
  const result = rerouteVehiclesForRoadClosure(
    state.roadVehicles,
    roadId,
    roadNetwork,
    city,
    { ...state, roadNetwork },
  )
  return { ...state, roadVehicles: result.vehicles, divertedCount: result.divertedCount, divertedRoutes: result.divertedRoutes }
}

function initialState(cityId = DEFAULT_CITY_ID) {
  const initialDensities = INDIAN_CITIES[cityId].densities
  const { queues, nextVehicleId } = createVehicleQueues(initialDensities)
  const city = INDIAN_CITIES[cityId]
  const roadTraffic = createInitialRoadTraffic(city)
  return {
    simulationRunning: false,
    timeScale: 1,
    mode: 'adaptive',
    cityId,
    densities: initialDensities,
    manualDensities: initialDensities,
    waitCycles: { North: 0, East: 0, South: 0, West: 0 },
    activeDirection: 'North',
    signalPhase: 'green',
    remainingTime: greenDuration(initialDensities.North),
    emergencyDirection: null,
    clockRemainderMs: 0,
    vehicleQueues: queues,
    nextVehicleId,
    intersectionAmbulance: null,
    ambulancePending: false,
    ambulanceGranted: false,
    ambulanceDestination: DEFAULT_AMBULANCE_DESTINATION,
    ambulanceSpeedKph: DEFAULT_AMBULANCE_SPEED,
    ambulanceJourney: null,
    ...roadTraffic,
    completedRoadTrips: 0,
    roadClockSeconds: 0,
    roadSpawnRemainderSeconds: 0,
    roadSpawnCursor: 0,
    roadDemandMultiplier: 1,
    roadScenario: 'normal',
    roadClosureAnalytics: null,
    roadAnnouncement: null,
    drivers: DRIVER_PROFILES.map((driver) => ({ ...driver, enabled: true })),
    proximityAlerts: {},
    notifications: [],
    nextNotificationId: 1,
    latestEmergencyAnnouncement: null,
    clearanceNotice: null,
    ticks: 0,
    nextLogId: 2,
    logs: [{
      id: 1,
      time: nowLabel(),
      title: 'Adaptive controller initialized',
      detail: `North approach selected · ${greenDuration(initialDensities.North)}s green · no conflicting phase`,
      type: 'system',
    }],
  }
}

function startNormalPhase(state, direction, logs = []) {
  const duration = state.mode === 'fixed' ? FIXED_GREEN : greenDuration(state.densities[direction])
  let nextState = {
    ...state,
    waitCycles: Object.fromEntries(DIRECTIONS.map((approach) => [approach, approach === direction ? 0 : state.waitCycles[approach] + 1])),
    signalPhase: 'green',
    activeDirection: direction,
    remainingTime: duration,
    emergencyDirection: null,
    ambulancePending: false,
    ambulanceGranted: false,
    intersectionAmbulance: null,
  }
  logs.forEach(({ title, detail, type }) => { nextState = addLog(nextState, title, detail, type) })
  return nextState
}

function advanceAmbulance(state, deltaSeconds, secondsElapsed) {
  let next = { ...state, ticks: state.ticks + secondsElapsed }
  next = ambulanceRouteAfterRoadChange(next, next.roadNetwork)
  const journey = next.ambulanceJourney
  if (!journey?.started || journey.completed) return next
  const routeRoads = journey.routeEdges.map((id) => next.roadNetwork.find((road) => road.id === id))
  const position = routePositionKm({ edges: routeRoads }, journey.progressKm)
  const edge = routeRoads[position.edgeIndex]
  if (!edge) return next
  const edgeStartKm = routeProgressAtEdge({ edges: routeRoads }, position.edgeIndex)
  const edgeEndKm = edgeStartKm + edge.distanceKm
  const distanceDelta = (journey.speedKph / 3600) * deltaSeconds
  if (journey.waitingForRoad) {
    const progressKm = Math.min(edgeEndKm, journey.progressKm + distanceDelta)
    next = { ...next, ambulanceJourney: { ...journey, progressKm } }
    return refreshProximity(next)
  }

  const approach = ambulanceApproachForNode(
    journey.routeNodes[position.edgeIndex],
    journey.routeNodes[position.edgeIndex + 1],
    INDIAN_CITIES[next.cityId],
  )
  const stopLineKm = Math.max(edgeStartKm, edgeEndKm - 0.01)
  const desiredProgressKm = Math.min(journey.totalDistanceKm, journey.progressKm + distanceDelta)
  if (approach && desiredProgressKm >= stopLineKm &&
    (next.signalPhase !== 'green' || next.activeDirection !== approach)) {
    const alreadyRequested = next.ambulancePending && next.emergencyDirection === approach
    next = {
      ...next,
      emergencyDirection: approach,
      ambulancePending: true,
      ambulanceGranted: false,
      remainingTime: next.signalPhase === 'green' ? Math.min(next.remainingTime, 3) : next.remainingTime,
      ambulanceJourney: { ...journey, progressKm: Math.min(journey.progressKm, stopLineKm), waitingForSignal: true },
    }
    if (!alreadyRequested) next = addLog(next, `Ambulance approaching signal · ${approach}`, 'Vehicle held before the intersection until a safe yellow and all-red clearance grants priority.', 'emergency')
    return refreshProximity(next)
  }

  const progressKm = desiredProgressKm
  const completed = progressKm >= journey.totalDistanceKm
  next = {
    ...next,
    ambulanceJourney: { ...journey, progressKm, completed },
  }
  next = refreshProximity(next)
  if (completed) {
    next = addLog(next, 'Ambulance reached simulated destination', `${INDIAN_CITIES[state.cityId].intersections[journey.destinationNode].name} · normal signal scheduling continues`, 'emergency')
    next = refreshProximity(next)
  }
  return next
}

function ambulanceRouteAfterRoadChange(state, roadNetwork) {
  const journey = state.ambulanceJourney
  if (!journey || journey.completed) return state
  if (!journey.started) {
    const routeIsAvailable = journey.routeEdges.every((id, index) => {
      const road = roadNetwork.find((segment) => segment.id === id)
      return road && isRoadDirectionOpen(road, journey.routeNodes[index], journey.routeNodes[index + 1])
    })
    if (routeIsAvailable && !journey.waitingForRoad) return state
    const route = cityRoute(state.cityId, journey.originNode, journey.destinationNode, { ...state, roadNetwork })
    if (!route) return { ...state, ambulanceJourney: { ...journey, waitingForRoad: true } }
    const routeNodes = route.nodes
    const routeEdges = route.edges.map((road) => road.id)
    const priorityDirection = ambulanceApproachOnRoute(routeNodes, INDIAN_CITIES[state.cityId])
    const updatedPriorityDirection = state.intersectionAmbulance?.entered
      ? state.emergencyDirection
      : priorityDirection
    const directionChanged = updatedPriorityDirection !== state.emergencyDirection
    const updated = {
      ...state,
      ambulanceJourney: {
        ...journey,
        routeNodes,
        routeEdges,
        totalDistanceKm: route.distanceKm,
        waitingForRoad: false,
      },
      ...(directionChanged && journey.routeBased ? {
        emergencyDirection: updatedPriorityDirection,
        ambulancePending: Boolean(updatedPriorityDirection),
        ambulanceGranted: false,
        intersectionAmbulance: updatedPriorityDirection ? state.intersectionAmbulance : null,
        ...(updatedPriorityDirection && state.signalPhase === 'green'
          ? { remainingTime: Math.min(state.remainingTime, 3) }
          : {}),
      } : directionChanged && updatedPriorityDirection ? {
        emergencyDirection: updatedPriorityDirection,
        ambulancePending: true,
        ambulanceGranted: false,
        remainingTime: state.signalPhase === 'green' ? Math.min(state.remainingTime, 3) : state.remainingTime,
      } : {}),
    }
    const routeChanged = routeEdges.join(',') !== journey.routeEdges.join(',')
    return routeChanged || directionChanged
      ? addLog(updated, 'Ambulance route recalculated', `${routeNodes.join(' → ')} · closure-aware simulated route${directionChanged && priorityDirection ? ` · ${priorityDirection} signal priority queued` : directionChanged ? ' · no intersection priority required' : ''}`, 'emergency')
      : updated
  }
  const routeEdges = journey.routeEdges.map((id) => roadNetwork.find((road) => road.id === id))
  const position = routePositionKm({ edges: routeEdges }, journey.progressKm)
  const currentIndex = position.edgeIndex
  const blockedAhead = journey.routeEdges.slice(currentIndex + 1).some((id) => {
    const road = roadNetwork.find((segment) => segment.id === id)
    const routeIndex = journey.routeEdges.indexOf(id, currentIndex + 1)
    const from = journey.routeNodes[routeIndex]
    const to = journey.routeNodes[routeIndex + 1]
    return !road || !isRoadDirectionOpen(road, from, to)
  })
  if (!blockedAhead && !journey.waitingForRoad) return state

  const currentNode = journey.routeNodes[currentIndex + 1]
  const route = cityRoute(state.cityId, currentNode, journey.destinationNode, { ...state, roadNetwork })
  if (!route) {
    if (journey.waitingForRoad) return state
    return {
      ...state,
      ambulanceJourney: { ...journey, waitingForRoad: true },
    }
  }
  const routeNodes = [...journey.routeNodes.slice(0, currentIndex + 2), ...route.nodes.slice(1)]
  const updatedRouteEdges = [...journey.routeEdges.slice(0, currentIndex + 1), ...route.edges.map((road) => road.id)]
  const totalDistanceKm = updatedRouteEdges.reduce((sum, id) => sum + (roadNetwork.find((road) => road.id === id)?.distanceKm ?? 0), 0)
  const priorityDirection = ambulanceApproachOnRoute(
    routeNodes,
    INDIAN_CITIES[state.cityId],
    'B',
    currentIndex + 1,
  )
  const updatedPriorityDirection = state.intersectionAmbulance?.entered
    ? state.emergencyDirection
    : priorityDirection
  const directionChanged = updatedPriorityDirection !== state.emergencyDirection
  const updated = {
    ...state,
    ambulanceJourney: {
      ...journey,
      routeNodes,
      routeEdges: updatedRouteEdges,
      totalDistanceKm,
      waitingForRoad: false,
    },
    ...(directionChanged && journey.routeBased ? {
      emergencyDirection: updatedPriorityDirection,
      ambulancePending: Boolean(updatedPriorityDirection),
      ambulanceGranted: false,
      intersectionAmbulance: updatedPriorityDirection ? state.intersectionAmbulance : null,
      ...(updatedPriorityDirection && state.signalPhase === 'green'
        ? { remainingTime: Math.min(state.remainingTime, 3) }
        : {}),
    } : directionChanged && updatedPriorityDirection ? {
      emergencyDirection: updatedPriorityDirection,
      ambulancePending: true,
      ambulanceGranted: false,
      remainingTime: state.signalPhase === 'green' ? Math.min(state.remainingTime, 3) : state.remainingTime,
    } : {}),
  }
  return addLog(updated, 'Ambulance route recalculated', `${routeNodes.join(' → ')} · closure-aware simulated route${directionChanged && priorityDirection ? ` · ${priorityDirection} signal priority queued` : directionChanged ? ' · no intersection priority required' : ''}`, 'emergency')
}

function setRoadClosure(state, { roadId, reason, mode = 'indefinite', direction, durationMinutes = 5 }) {
  const selected = state.roadNetwork.find((road) => road.id === roadId)
  if (!selected) return state
  const affectedDrivers = driversAffectedByRoad(state, roadId)
  if (direction
    ? selected.closedDirections.includes(direction)
    : selected.closed) return state
  const closureExpiresAt = mode === 'temporary'
    ? state.roadClockSeconds + Math.max(1, Number(durationMinutes) || 5) * 60
    : null
  let roadNetwork = state.roadNetwork.map((road) => {
    if (road.id !== roadId) return road
    const conditions = {
      accident: road.accident || reason === 'Road accident',
      waterlogging: road.waterlogging || reason === 'Waterlogging',
      construction: road.construction || reason === 'Construction work',
    }
    if (!direction) return { ...road, ...conditions, closed: true, closureReason: reason, closureMode: mode, closureExpiresAt }
    const closedDirections = [...new Set([...road.closedDirections, direction])]
    return {
      ...road,
      ...conditions,
      closedDirections,
      closed: closedDirections.length >= 2,
      closureReason: reason,
      closureMode: mode,
      closureExpiresAt,
    }
  })
  roadNetwork = deriveRoadNetwork(roadNetwork, state.roadVehicles, state.ambulanceJourney)
  let next = applyRoadNetworkState({
    ...state,
    roadClosureAnalytics: {
      roadId,
      before: summarizeRoadNetwork(state.roadNetwork),
      after: summarizeRoadNetwork(roadNetwork),
      divertedVehicles: state.roadClosureAnalytics?.divertedVehicles ?? 0,
      affectedRoadIds: state.roadClosureAnalytics?.affectedRoadIds ?? [],
      closedAt: nowLabel(),
    },
  }, roadNetwork)
  const reroute = replaceVehicleRouteAfterClosure(next, roadId, roadNetwork)
  const { divertedCount, divertedRoutes, ...rerouted } = reroute
  next = applyRoadNetworkState(rerouted, roadNetwork, rerouted.roadVehicles)
  next = ambulanceRouteAfterRoadChange(next, next.roadNetwork)
  next = logRoadSignalTiming(state, next)
  next = updateRoadClosureAnalytics(next, divertedCount)
  const directionLabel = direction ? ` (${direction.replace('>', ' to ')})` : ''
  next = addLog(next, `Road ${roadId} closed · ${reason}`, `${selected.name}${directionLabel} · ${mode === 'temporary' ? `temporary closure for ${durationMinutes} minutes` : 'indefinite closure'} · new routes exclude this movement`, 'warning')
  next = addLog(next, 'Alternative routes calculated', `${divertedCount} active simulated vehicle${divertedCount === 1 ? '' : 's'} rerouted; new trips avoid ${selected.name}.`, 'decision')
  divertedRoutes.slice(0, 3).forEach((route) => {
    next = addLog(next, `Vehicles redirected through ${route}`, `Diversion around closed road ${roadId}.`, 'decision')
  })
  next = notifyRoadUpdate(
    next,
    selected,
    'Road closure · simulated driver advisory',
    `${selected.name} between ${INDIAN_CITIES[state.cityId].intersections[selected.from].name} and ${INDIAN_CITIES[state.cityId].intersections[selected.to].name} is closed due to ${reason.toLowerCase()}. Alternative routes are being recalculated for ${affectedDrivers.length} affected simulated driver${affectedDrivers.length === 1 ? '' : 's'}.`,
  )
  return addLog(next, 'Affected drivers notified', `${affectedDrivers.length} simulated driver${affectedDrivers.length === 1 ? '' : 's'} on this road or planned route · alert added to the notification centre.`, 'system')
}

function reopenRoad(state, roadId, direction) {
  const selected = state.roadNetwork.find((road) => road.id === roadId)
  if (!selected) return state
  const roadNetwork = deriveRoadNetwork(state.roadNetwork.map((road) => {
    if (road.id !== roadId) return road
    if (direction) {
      const closedDirections = road.closedDirections.filter((item) => item !== direction)
      return {
        ...road,
        closedDirections,
        closed: closedDirections.length >= 2,
        closureMode: '',
        closureReason: '',
        closureExpiresAt: null,
      }
    }
    return {
      ...road,
      closed: false,
      closedDirections: [],
      closureReason: '',
      closureMode: '',
      closureExpiresAt: null,
      construction: false,
    }
  }), state.roadVehicles, state.ambulanceJourney)
  let next = applyRoadNetworkState(state, roadNetwork)
  next = logRoadSignalTiming(state, next)
  next = ambulanceRouteAfterRoadChange(next, roadNetwork)
  next = addLog(next, `Road ${roadId} reopened`, `${selected.name} is available for new simulated trips.`, 'system')
  next = notifyRoadUpdate(next, selected, 'Road reopened', `${selected.name} has reopened. Traffic will redistribute as vehicles enter the available route.`, 'reopen')
  return updateRoadClosureAnalytics(next)
}

function updateRoadIncident(state, roadId, incident, enabled = true) {
  const selected = state.roadNetwork.find((road) => road.id === roadId)
  if (!selected) return state
  const incidentField = incident === 'water' ? 'waterlogging' : incident
  let roadNetwork = state.roadNetwork.map((road) => road.id === roadId
    ? { ...road, [incidentField]: enabled }
    : road)
  if (!enabled && selected.closureReason === (incident === 'water' ? 'Waterlogging' : incident === 'accident' ? 'Road accident' : 'Construction work')) {
    roadNetwork = roadNetwork.map((road) => road.id === roadId
      ? { ...road, closed: false, closedDirections: [], closureReason: '', closureMode: '', closureExpiresAt: null }
      : road)
  }
  roadNetwork = deriveRoadNetwork(roadNetwork, state.roadVehicles, state.ambulanceJourney)
  let next = applyRoadNetworkState(state, roadNetwork)
  next = logRoadSignalTiming(state, next)
  const label = incident === 'water' ? 'Waterlogging' : incident === 'accident' ? 'Accident' : incident === 'construction' ? 'Construction' : 'Weather'
  next = addLog(next, `${label} ${enabled ? 'simulated' : 'cleared'} · road ${roadId}`, `${selected.name} · route costs and recommendations updated`, enabled ? 'warning' : 'system')
  if (enabled) {
    next = notifyRoadUpdate(next, selected, `${label} warning · simulated`, `${label} conditions are affecting ${selected.name}. Route recommendations now account for this incident.`, 'incident')
  }
  return ambulanceRouteAfterRoadChange(next, roadNetwork)
}

function adjustRoadTraffic(state, roadId, amount, from = null) {
  const road = state.roadNetwork.find((item) => item.id === roadId)
  if (!road) return state
  const origin = from ?? road.from
  const destination = origin === road.from ? road.to : road.from
  const capacity = directionCapacity(road, origin, destination)
  const active = state.roadVehicles.filter((vehicle) =>
    vehicle.roadId === roadId && vehicle.fromNode === origin && vehicle.toNode === destination,
  )
  let roadVehicles = state.roadVehicles
  let nextRoadVehicleId = state.nextRoadVehicleId
  let adjusted = 0
  if (amount > 0) {
    for (let index = 0; index < amount && active.length + adjusted < capacity; index += 1) {
      const toNode = INDIAN_CITIES[state.cityId].intersectionIds[
        (INDIAN_CITIES[state.cityId].intersectionIds.indexOf(destination) + index + 2) % INDIAN_CITIES[state.cityId].intersectionIds.length
      ]
      const vehicle = createRoadVehicle(nextRoadVehicleId, origin, toNode, state.roadNetwork, INDIAN_CITIES[state.cityId], roadId)
      if (!vehicle) continue
      const directionalVehicles = roadVehicles.filter((item) =>
        item.roadId === roadId && item.fromNode === origin && item.toNode === destination,
      )
      const tailProgress = directionalVehicles.length
        ? Math.min(...directionalVehicles.map((item) => item.progress)) - 0.07
        : 0
      if (tailProgress < 0) break
      const entered = {
        ...vehicle,
        roadId,
        fromNode: origin,
        toNode: destination,
        progress: tailProgress,
      }
      roadVehicles = [...roadVehicles, entered]
      nextRoadVehicleId += 1
      adjusted += 1
    }
  } else {
    const removable = active
      .filter((vehicle) => vehicle.progress <= 0.2)
      .sort((left, right) => left.progress - right.progress)
      .slice(0, Math.abs(amount))
    const removeIds = new Set(removable.map((vehicle) => vehicle.id))
    roadVehicles = state.roadVehicles.filter((vehicle) => !removeIds.has(vehicle.id))
    adjusted = removable.length
  }
  const roadNetwork = deriveRoadNetwork(state.roadNetwork, roadVehicles, state.ambulanceJourney)
  const next = {
    ...logRoadSignalTiming(state, applyRoadNetworkState(state, state.roadNetwork, roadVehicles)),
    nextRoadVehicleId,
  }
  const detail = amount > 0
    ? `${adjusted} vehicle${adjusted === 1 ? '' : 's'} entered ${road.name} · ${roadNetwork.find((item) => item.id === roadId).currentVehicleCount}/${road.capacity} total capacity`
    : `${adjusted} queued vehicle${adjusted === 1 ? '' : 's'} removed from ${road.name}`
  return addLog(next, adjusted ? `Traffic ${amount > 0 ? 'increased' : 'decreased'} · ${roadId}` : 'Road traffic unchanged', detail, adjusted ? 'input' : 'warning')
}

function roadScenarioState(state, scenario) {
  const city = INDIAN_CITIES[state.cityId]
  const roads = createRoadNetwork(city).map((road) => ({
    ...road,
    closed: false,
    closureReason: '',
    closureMode: '',
    closureExpiresAt: null,
    closedDirections: [],
    accident: false,
    waterlogging: false,
    construction: false,
  }))
  const { vehicles, nextId } = createInitialRoadVehicles(city, roads, state.nextRoadVehicleId)
  let next = {
    ...state,
    roadNetwork: deriveRoadNetwork(roads, vehicles),
    roadVehicles: vehicles,
    nextRoadVehicleId: nextId,
    completedRoadTrips: 0,
    roadScenario: scenario,
    roadClosureAnalytics: null,
    roadAnnouncement: null,
    roadSpawnRemainderSeconds: 0,
    roadSpawnCursor: 0,
    simulationRunning: true,
  }
  const scenarios = {
    'major-accident': { roadId: 'BC', incident: 'accident', close: true, reason: 'Road accident' },
    'single-closure': { roadId: 'BE', close: true, reason: 'Construction work' },
    'multiple-closures': { roadId: 'BC', incident: 'accident', close: true, reason: 'Road accident', alsoClose: 'DE' },
    'heavy-rainfall': { incidents: [{ roadId: 'AD', incident: 'water' }, { roadId: 'CF', incident: 'weather' }] },
    waterlogging: { roadId: 'AD', incident: 'water', direction: roadDirectionId('A', 'D') },
    'festival-congestion': { roadId: 'BE', incident: null },
    'morning-rush': { roadId: 'AB', incident: null },
    'evening-rush': { roadId: 'BC', incident: null },
    'ambulance-emergency': { roadId: null },
    normal: { roadId: null },
  }
  const selection = scenarios[scenario] ?? scenarios.normal
  selection.incidents?.forEach(({ roadId, incident }) => {
    next = updateRoadIncident(next, roadId, incident, true)
  })
  if (selection.roadId && selection.incident) next = updateRoadIncident(next, selection.roadId, selection.incident, true)
  if (selection.roadId && selection.close) {
    next = setRoadClosure(next, { roadId: selection.roadId, reason: selection.reason, mode: 'indefinite' })
  }
  if (selection.alsoClose) {
    next = setRoadClosure(next, { roadId: selection.alsoClose, reason: 'Maintenance', mode: 'indefinite' })
  }
  if (selection.direction) {
    next = setRoadClosure(next, { roadId: selection.roadId, reason: 'Waterlogging', mode: 'indefinite', direction: selection.direction })
  }
  if (scenario === 'morning-rush' || scenario === 'evening-rush' || scenario === 'festival-congestion') {
    next = { ...next, roadDemandMultiplier: scenario === 'festival-congestion' ? 2.5 : 2 }
    for (let index = 0; index < 3; index += 1) {
      next = adjustRoadTraffic(next, selection.roadId, 1)
    }
  } else {
    next = { ...next, roadDemandMultiplier: 1 }
  }
  next = addLog(next, `Road scenario loaded · ${scenario.replaceAll('-', ' ')}`, 'Connected road-network simulation is running with labelled demonstration data.', 'system')
  if (scenario === 'ambulance-emergency') return reducer(next, { type: 'REQUEST_AMBULANCE', direction: 'West' })
  return next
}

function reducer(state, action) {
  switch (action.type) {
    case 'START': {
      if (state.simulationRunning) return state
      const next = { ...state, simulationRunning: true }
      return addLog(next, 'Simulation started', `${state.mode === 'adaptive' ? 'Adaptive' : 'Fixed-time'} control · ${state.activeDirection} is green`, 'system')
    }
    case 'PAUSE': {
      if (!state.simulationRunning) return state
      return addLog({ ...state, simulationRunning: false }, 'Simulation paused', `${state.activeDirection} ${state.signalPhase} phase held at ${state.remainingTime}s`, 'system')
    }
    case 'RESET': {
      const fresh = initialState(state.cityId)
      return addLog({ ...fresh, logs: state.logs, nextLogId: state.nextLogId, nextNotificationId: state.nextNotificationId }, 'Simulation reset', 'Signals returned to a safe North-green starting state', 'system')
    }
    case 'SET_CITY': {
      if (state.cityId === action.cityId) return state
      const roadTraffic = createInitialRoadTraffic(INDIAN_CITIES[action.cityId], state.nextRoadVehicleId)
      const next = {
        ...state,
        cityId: action.cityId,
        densities: action.densities,
        manualDensities: action.densities,
        ...roadTraffic,
        completedRoadTrips: 0,
        roadClockSeconds: 0,
        roadSpawnRemainderSeconds: 0,
        roadSpawnCursor: 0,
        roadDemandMultiplier: 1,
        roadScenario: 'normal',
        roadClosureAnalytics: null,
        roadAnnouncement: null,
        remainingTime: state.signalPhase === 'green' && state.mode === 'adaptive' && !state.ambulanceGranted && !state.ambulancePending
          ? greenDuration(action.densities[state.activeDirection])
          : state.remainingTime,
      }
      return addLog(refreshProximity(addLog(next, `${action.cityName} demonstration data loaded`, 'Simulated traffic densities updated · signal clearance and ambulance priority preserved', 'system')), `${action.cityName} route data refreshed`, 'Proximity matching now uses this city’s simulated road names and conditions.', 'system')
    }
    case 'SET_MODE': {
      if (state.mode === action.mode) return state
      const next = {
        ...state,
        mode: action.mode,
        remainingTime: state.signalPhase === 'green' && !state.ambulanceGranted && !state.ambulancePending
          ? action.mode === 'fixed' ? FIXED_GREEN : greenDuration(state.densities[state.activeDirection])
          : state.remainingTime,
      }
      return addLog(next, `${action.mode === 'adaptive' ? 'Adaptive' : 'Fixed-time'} control selected`, state.signalPhase === 'green' ? `${state.activeDirection} green updated to ${next.remainingTime}s` : `Selection will apply at the next green phase`, 'decision')
    }
    case 'SET_DENSITY': {
      const manualDensities = { ...state.manualDensities, [action.direction]: action.value }
      const densities = signalDensitiesForRoads(manualDensities, state.roadNetwork)
      const next = {
        ...state,
        manualDensities,
        densities,
        remainingTime: state.signalPhase === 'green' && state.mode === 'adaptive' && !state.ambulanceGranted && !state.ambulancePending && state.activeDirection === action.direction
          ? greenDuration(densities[action.direction])
          : state.remainingTime,
      }
      return addLog(next, `${action.direction} traffic density updated`, `${action.value}% density · ${targetVehicleCount(action.value)} vehicles queued${state.activeDirection === action.direction && state.signalPhase === 'green' && state.mode === 'adaptive' ? ` · green recalculated to ${next.remainingTime}s` : ''}`, 'input')
    }
    case 'SET_CAMERA_DENSITIES': {
      const manualDensities = { ...state.manualDensities, ...action.densities }
      const densities = signalDensitiesForRoads(manualDensities, state.roadNetwork)
      const activeDirection = state.activeDirection
      const next = {
        ...state,
        manualDensities,
        densities,
        remainingTime: state.signalPhase === 'green' && state.mode === 'adaptive' && !state.ambulanceGranted && !state.ambulancePending
          ? greenDuration(densities[activeDirection])
          : state.remainingTime,
      }
      return addLog(next, 'AI camera density synchronized', `${Object.entries(action.densities).map(([direction, density]) => `${direction} ${density}%`).join(' · ')}`, 'decision')
    }
    case 'SET_TIME_SCALE': {
      const timeScale = [1, 2, 5].includes(action.value) ? action.value : 1
      if (state.timeScale === timeScale) return state
      return addLog({ ...state, timeScale }, `Simulation speed set to ${timeScale}x`, 'Signal timing and road vehicle movement use the shared simulation clock.', 'input')
    }
    case 'SET_AMBULANCE_CONFIG': {
      const ambulanceDestination = action.destinationNode ?? state.ambulanceDestination
      const ambulanceSpeedKph = Math.max(20, Math.min(80, Number(action.speedKph ?? state.ambulanceSpeedKph)))
      if (ambulanceDestination === state.ambulanceDestination && ambulanceSpeedKph === state.ambulanceSpeedKph) return state
      return {
        ...state,
        ambulanceDestination,
        ambulanceSpeedKph,
      }
    }
    case 'UPDATE_DRIVER': {
      const drivers = state.drivers.map((driver) => driver.id === action.driverId
        ? { ...driver, ...action.updates }
        : driver)
      const proximityAlerts = { ...state.proximityAlerts }
      if (action.updates.enabled !== false) delete proximityAlerts[action.driverId]
      const updated = addLog({ ...state, drivers, proximityAlerts }, 'Simulated driver profile updated', 'Driver road position, planned route or alert radius changed.', 'input')
      return refreshProximity(updated)
    }
    case 'CLOSE_ROAD':
      return setRoadClosure(state, action)
    case 'REOPEN_ROAD':
      return reopenRoad(state, action.roadId, action.direction)
    case 'SET_ROAD_LANE_BLOCK': {
      const selected = state.roadNetwork.find((road) => road.id === action.roadId)
      if (!selected) return state
      const lanes = { ...selected.blockedLanesByDirection }
      if (action.blocked) lanes[action.direction] = 1
      else delete lanes[action.direction]
      const roadNetwork = deriveRoadNetwork(state.roadNetwork.map((road) =>
        road.id === action.roadId ? { ...road, blockedLanesByDirection: lanes } : road,
      ), state.roadVehicles, state.ambulanceJourney)
      const reroute = replaceVehicleRouteAfterClosure(state, action.roadId, roadNetwork)
      const { divertedCount, divertedRoutes, ...next } = reroute
      let updated = applyRoadNetworkState(next, roadNetwork, next.roadVehicles)
      updated = ambulanceRouteAfterRoadChange(updated, updated.roadNetwork)
      updated = logRoadSignalTiming(state, updated)
      updated = addLog(updated, `Lane ${action.blocked ? 'blocked' : 'reopened'} · ${action.roadId}`, `${selected.name} · ${action.direction.replace('>', ' to ')} · ${divertedCount} active vehicle${divertedCount === 1 ? '' : 's'} rerouted`, action.blocked ? 'warning' : 'system')
      if (divertedRoutes.length) updated = addLog(updated, `Vehicles redirected through ${divertedRoutes[0]}`, `A lane restriction changed the available route on ${selected.name}.`, 'decision')
      return updated
    }
    case 'SET_ROAD_INCIDENT':
      return updateRoadIncident(state, action.roadId, action.incident, action.enabled)
    case 'CLEAR_ROAD_INCIDENT': {
      let next = updateRoadIncident(state, action.roadId, 'accident', false)
      next = updateRoadIncident(next, action.roadId, 'construction', false)
      next = updateRoadIncident(next, action.roadId, 'water', false)
      next = updateRoadIncident(next, action.roadId, 'weather', false)
      const road = next.roadNetwork.find((item) => item.id === action.roadId)
      next = notifyRoadUpdate(next, road, 'Road incident cleared', `Simulated incidents on ${road.name} have been cleared. Route costs are recalculated.`, 'incident-clear')
      return addLog(next, `Road incident cleared · ${action.roadId}`, 'Traffic and route costs are recalculated from current simulated conditions.', 'system')
    }
    case 'CLEAR_ROAD_ANNOUNCEMENT':
      return state.roadAnnouncement?.id === action.id ? { ...state, roadAnnouncement: null } : state
    case 'INCREASE_ROAD_TRAFFIC':
      return adjustRoadTraffic(state, action.roadId, 3, action.from)
    case 'DECREASE_ROAD_TRAFFIC':
      return adjustRoadTraffic(state, action.roadId, -3, action.from)
    case 'ADD_ROAD_AMBULANCE': {
      const road = state.roadNetwork.find((item) => item.id === action.roadId)
      if (!road) return state
      const originNode = action.originNode ?? road.from
      const destinationNode = action.destinationNode ?? road.to
      const route = cityRoute(state.cityId, originNode, destinationNode, state)
      if (!route) return addLog(state, 'Ambulance route unavailable', `No open route connects ${INDIAN_CITIES[state.cityId].intersections[originNode].name} to ${INDIAN_CITIES[state.cityId].intersections[destinationNode].name}.`, 'warning')
      const direction = ambulanceApproachOnRoute(route.nodes, INDIAN_CITIES[state.cityId])
      return reducer(state, { type: 'REQUEST_AMBULANCE', direction, originNode, destinationNode, routeBased: true })
    }
    case 'SET_ROAD_SCENARIO':
      return roadScenarioState(state, action.scenario)
    case 'CLEAR_CLEARANCE_NOTICE':
      return state.clearanceNotice ? { ...state, clearanceNotice: null } : state
    case 'REQUEST_AMBULANCE': {
      if (state.emergencyDirection || (state.ambulanceJourney && !state.ambulanceJourney.completed)) {
        return addLog(state, 'Ambulance request queued', `${action.direction} request not accepted · clear the active ambulance first`, 'warning')
      }
      const journey = createAmbulanceJourney(state, action)
      if (!journey) return addLog(state, 'Ambulance route unavailable', `No open simulated route connects ${INDIAN_CITIES[state.cityId].intersections[action.originNode ?? 'B'].name} to ${INDIAN_CITIES[state.cityId].intersections[action.destinationNode ?? state.ambulanceDestination].name}.`, 'warning')
      const priorityDirection = action.routeBased
        ? ambulanceApproachOnRoute(journey.routeNodes, INDIAN_CITIES[state.cityId])
        : action.direction
      journey.direction = priorityDirection
      const matchedDrivers = matchingDriverNames({ ...state, ambulanceJourney: journey })
      if (action.routeBased && !priorityDirection) {
        const next = {
          ...state,
          simulationRunning: true,
          ambulanceDestination: journey.destinationNode,
          ambulanceSpeedKph: journey.speedKph,
          ambulanceJourney: { ...journey, started: true },
        }
        const detected = addLog(next, 'Ambulance detected · road network', 'Selected route does not enter the signalized intersection · no intersection priority requested', 'emergency')
        const routed = addLog(detected, 'Ambulance route calculated', `${journey.routeNodes.join(' → ')} · ${journey.totalDistanceKm.toFixed(1)} km · ${journey.speedKph} km/h simulated speed`, 'emergency')
        return addLog(routed, 'Nearby simulated drivers identified', `${matchedDrivers.length} driver profile${matchedDrivers.length === 1 ? '' : 's'} overlap the ambulance road or planned route${matchedDrivers.length ? ` · ${matchedDrivers.join(', ')}` : ''}`, 'emergency')
      }
      const intersectionAmbulance = {
        direction: priorityDirection,
        progress: STOP_LINE_PROGRESS - 0.04,
        entered: false,
        completed: false,
      }
      if (!state.simulationRunning) {
        const alreadyGreen = state.signalPhase === 'green' && state.activeDirection === priorityDirection
        const next = {
          ...state,
          simulationRunning: true,
          emergencyDirection: priorityDirection,
          intersectionAmbulance,
          ambulancePending: !alreadyGreen,
          ambulanceGranted: alreadyGreen,
          ambulanceDestination: journey.destinationNode,
          ambulanceSpeedKph: journey.speedKph,
          ambulanceJourney: { ...journey, started: alreadyGreen },
          remainingTime: alreadyGreen
            ? Math.max(state.remainingTime, AMBULANCE_GREEN)
            : state.signalPhase === 'green' ? Math.min(state.remainingTime, 3) : state.remainingTime,
        }
        const started = addLog(next, 'Simulation started for emergency response', `${state.mode === 'adaptive' ? 'Adaptive' : 'Fixed-time'} controller · ${state.activeDirection} is green`, 'system')
        const detected = addLog(started, `Ambulance detected · ${priorityDirection}`, alreadyGreen
          ? 'Approach already has green · checking conflicting movements before entry'
          : `${state.activeDirection} green ends within ${next.remainingTime}s · full yellow and all-red clearance before priority grant`, 'emergency')
        const granted = alreadyGreen
          ? addLog(detected, `Ambulance priority granted · ${priorityDirection}`, 'Approach already has green · conflicting movements remain red', 'emergency')
          : detected
        const routed = addLog(granted, 'Ambulance route calculated', `${journey.routeNodes.join(' → ')} · ${journey.totalDistanceKm.toFixed(1)} km · ${journey.speedKph} km/h simulated speed`, 'emergency')
        return addLog(routed, 'Nearby simulated drivers identified', `${matchedDrivers.length} driver profile${matchedDrivers.length === 1 ? '' : 's'} overlap the ambulance road or planned route${matchedDrivers.length ? ` · ${matchedDrivers.join(', ')}` : ''}`, 'emergency')
      }
      if (state.signalPhase === 'green' && state.activeDirection === priorityDirection) {
        const next = {
          ...state,
          emergencyDirection: priorityDirection,
          intersectionAmbulance,
          ambulanceGranted: true,
          ambulanceDestination: journey.destinationNode,
          ambulanceSpeedKph: journey.speedKph,
          ambulanceJourney: { ...journey, started: true },
          remainingTime: Math.max(state.remainingTime, AMBULANCE_GREEN),
        }
        const detected = addLog(next, `Ambulance detected · ${priorityDirection}`, 'Approach already has green · checking conflicting movements before entry', 'emergency')
        const granted = addLog(detected, `Ambulance priority granted · ${priorityDirection}`, 'Approach already has green · conflicting movements remain red', 'emergency')
        const routed = addLog(granted, 'Ambulance route calculated', `${journey.routeNodes.join(' → ')} · ${journey.totalDistanceKm.toFixed(1)} km · ${journey.speedKph} km/h simulated speed`, 'emergency')
        return addLog(routed, 'Nearby simulated drivers identified', `${matchedDrivers.length} driver profile${matchedDrivers.length === 1 ? '' : 's'} overlap the ambulance road or planned route${matchedDrivers.length ? ` · ${matchedDrivers.join(', ')}` : ''}`, 'emergency')
      }
      const next = {
        ...state,
        emergencyDirection: priorityDirection,
        intersectionAmbulance,
        ambulancePending: true,
        ambulanceDestination: journey.destinationNode,
        ambulanceSpeedKph: journey.speedKph,
        ambulanceJourney: journey,
        remainingTime: state.signalPhase === 'green' ? Math.min(state.remainingTime, 3) : state.remainingTime,
      }
      const currentPhaseDetail = state.signalPhase === 'green'
        ? `${state.activeDirection} green ends within ${next.remainingTime}s · full yellow and all-red clearance before priority grant`
        : `${state.signalPhase} completes before priority grant · yellow and all-red interlock remains active`
      const detected = addLog(next, `Ambulance detected · ${priorityDirection}`, currentPhaseDetail, 'emergency')
      const routed = addLog(detected, 'Ambulance route calculated', `${journey.routeNodes.join(' → ')} · ${journey.totalDistanceKm.toFixed(1)} km · ${journey.speedKph} km/h simulated speed`, 'emergency')
      return addLog(routed, 'Nearby simulated drivers identified', `${matchedDrivers.length} driver profile${matchedDrivers.length === 1 ? '' : 's'} overlap the ambulance road or planned route${matchedDrivers.length ? ` · ${matchedDrivers.join(', ')}` : ''}`, 'emergency')
    }
    case 'TICK': {
      if (!state.simulationRunning) return state
      const deltaMs = (action.deltaMs ?? TIMER_INTERVAL_MS) * state.timeScale
      const accumulatedMs = state.clockRemainderMs + deltaMs
      const secondsElapsed = Math.floor(accumulatedMs / 1000)
      let clocked = advanceVehicleQueues(state, deltaMs / 1000)
      clocked = advanceIntersectionAmbulance(clocked, deltaMs / 1000)
      clocked = advanceAmbulance(clocked, deltaMs / 1000, secondsElapsed)
      const roadProgress = advanceRoadTraffic(clocked, deltaMs / 1000, INDIAN_CITIES[state.cityId])
      const { divertedCount, divertedRoutes, divertedEntryRoads, ...roadState } = roadProgress
      clocked = {
        ...clocked,
        ...roadState,
        densities: signalDensitiesForRoads(clocked.manualDensities, roadState.roadNetwork),
      }
      if (divertedCount) {
        clocked = updateRoadClosureAnalytics(clocked, divertedCount)
        clocked = addLog(clocked, 'Alternative routes recalculated', `${divertedCount} vehicle${divertedCount === 1 ? '' : 's'} diverted around a closure · ${divertedRoutes.slice(0, 2).join(' · ')}`, 'decision')
      }
      const divertedRoadIds = new Set(divertedEntryRoads)
      divertedRoadIds.forEach((roadId) => {
        const road = clocked.roadNetwork.find((item) => item.id === roadId)
        if (road) clocked = addLog(clocked, `Traffic density increased on road ${roadId}`, `A diverted vehicle entered ${road.name} · ${road.currentVehicleCount}/${road.capacity} vehicles · ${road.density}% density.`, 'warning')
      })
      roadProgress.roadNetwork.forEach((road) => {
        const previous = state.roadNetwork.find((item) => item.id === road.id)
        if (road.density < 61 || (previous?.density ?? 0) >= 61) return
        clocked = addLog(clocked, `Heavy congestion detected · ${road.name}`, `${road.density}% simulated density · route costs refreshed.`, 'warning')
        clocked = notifyRoadUpdate(clocked, road, 'Heavy congestion · simulated', `Heavy congestion detected on ${road.name} at ${road.density}% density. Recommended routes have been recalculated.`, 'congestion')
      })
      const expiredClosures = clocked.roadNetwork.filter((road) =>
        road.closureExpiresAt !== null && road.closureExpiresAt !== undefined &&
        road.closureExpiresAt <= clocked.roadClockSeconds,
      )
      expiredClosures.forEach((road) => {
        clocked = reopenRoad(clocked, road.id)
      })
      clocked = { ...clocked, clockRemainderMs: accumulatedMs - secondsElapsed * 1000 }
      if (!secondsElapsed) return clocked
      if (state.remainingTime > 1) return { ...clocked, remainingTime: state.remainingTime - secondsElapsed }

      if (state.signalPhase === 'green') {
        const next = { ...clocked, signalPhase: 'yellow', remainingTime: YELLOW_SECONDS }
        return state.ambulanceGranted
          ? addLog(next, `Signal priority window complete · ${state.activeDirection}`, 'Protected movement ended · normal signal scheduling resumes through yellow and all-red clearance', 'emergency')
          : addLog(next, `${state.activeDirection} green complete`, `Yellow clearance started · ${state.ambulancePending ? `${state.emergencyDirection} priority is waiting` : 'adaptive phase rotation queued'}`, 'decision')
      }

      if (state.signalPhase === 'yellow') {
        const next = { ...clocked, signalPhase: 'all-red', remainingTime: ALL_RED_SECONDS }
        return addLog(next, 'All-red safety clearance', `All approaches red for ${ALL_RED_SECONDS}s · intersection clearing before the next grant`, 'safety')
      }

      const intersectionOccupied = DIRECTIONS.some((direction) =>
        clocked.vehicleQueues[direction].some((vehicle) => vehicle.entered && vehicle.progress < EXIT_LINE_PROGRESS),
      ) || (
        clocked.intersectionAmbulance?.entered &&
        clocked.intersectionAmbulance.progress < EXIT_LINE_PROGRESS
      )
      if (intersectionOccupied) {
        return addLog({ ...clocked, remainingTime: 1 }, 'All-red clearance extended', 'A vehicle is still crossing the conflict zone · all approaches remain red', 'safety')
      }

      if (state.ambulancePending && state.emergencyDirection) {
        const direction = state.emergencyDirection
        const next = {
          ...clocked,
          signalPhase: 'green',
          activeDirection: direction,
          remainingTime: AMBULANCE_GREEN,
          ambulancePending: false,
          ambulanceGranted: true,
          ambulanceJourney: state.ambulanceJourney ? { ...state.ambulanceJourney, started: true } : null,
        }
        return addLog(next, `Ambulance priority granted · ${direction}`, `${AMBULANCE_GREEN}s protected green · all conflicting approaches remain red`, 'emergency')
      }

      const direction = chooseNextDirection(clocked)
      const duration = clocked.mode === 'fixed' ? FIXED_GREEN : greenDuration(clocked.densities[direction])
      const next = startNormalPhase(clocked, direction)
      return addLog(next, `${clocked.mode === 'adaptive' ? 'Adaptive' : 'Fixed-time'} decision · ${direction} green`, `${clocked.mode === 'adaptive' ? `${clocked.densities[direction]}% density · proportional ${duration}s green` : `${duration}s fixed green`} · conflicting approaches red`, 'decision')
    }
    default:
      return state
  }
}

export function TrafficSimulationProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, undefined, initialState)
  const { city } = useCity()

  useEffect(() => {
    dispatch({ type: 'SET_CITY', cityId: city.id, cityName: city.name, densities: city.densities })
  }, [city.id, city.name, city.densities])

  useEffect(() => {
    if (!state.simulationRunning) return undefined
    const timer = window.setInterval(() => dispatch({ type: 'TICK', deltaMs: TIMER_INTERVAL_MS }), TIMER_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [state.simulationRunning])

  return <TrafficSimulationContext.Provider value={{ state, dispatch }}>{children}</TrafficSimulationContext.Provider>
}

// The simulator page also exposes its shared provider and hook to sibling routes.
// oxlint-disable-next-line react/only-export-components
export function useTrafficSimulation() {
  const context = useContext(TrafficSimulationContext)
  if (!context) throw new Error('useTrafficSimulation must be used within TrafficSimulationProvider')
  return context
}

function SignalLamp({ color, active }) {
  return <span className={`signal-lamp lamp-${color}${active ? ' lamp-active' : ''}`} />
}

function signalColorFor(state, direction) {
  if (state.signalPhase === 'green' && state.activeDirection === direction) return 'green'
  if (state.signalPhase === 'yellow' && state.activeDirection === direction) return 'yellow'
  return 'red'
}

function signalPosition(direction) {
  switch (direction) {
    case 'North':
      return { left: '66%', top: '30%' }
    case 'South':
      return { left: '34%', top: '70%' }
    case 'East':
      return { left: '70%', top: '68%' }
    case 'West':
      return { left: '30%', top: '32%' }
    default:
      return { left: '50%', top: '50%' }
  }
}

function vehiclePosition(direction, progress, ambulance = false) {
  const alongRoad = `${4 + progress * 92}%`
  const laneOffset = ambulance ? 61 : 56
  switch (direction) {
    case 'North':
      return { left: `${laneOffset}%`, top: alongRoad }
    case 'South':
      return { left: `${100 - laneOffset}%`, top: `${100 - Number.parseFloat(alongRoad)}%` }
    case 'East':
      return { left: `${100 - Number.parseFloat(alongRoad)}%`, top: `${laneOffset}%` }
    case 'West':
      return { left: alongRoad, top: `${100 - laneOffset}%` }
    default:
      return { left: '50%', top: '50%' }
  }
}

function Intersection({ state, counts, city }) {
  return (
    <div
      className="sim-intersection"
      aria-label={`Simulated four-way intersection in ${city.name}. Left-hand traffic. ${state.activeDirection} signal is ${state.signalPhase}.`}
      data-active-direction={state.activeDirection}
      data-signal-phase={state.signalPhase}
    >
      <div className="city-block block-nw" /><div className="city-block block-ne" />
      <div className="city-block block-sw" /><div className="city-block block-se" />
      <div className="intersection-road road-ns" /><div className="intersection-road road-ew" />
      <div className="road-markers road-markers-ns" /><div className="road-markers road-markers-ew" />
      <div className="crosswalk crosswalk-n" /><div className="crosswalk crosswalk-s" />
      <div className="crosswalk crosswalk-e" /><div className="crosswalk crosswalk-w" />
      <div className="stop-line stop-line-north" /><div className="stop-line stop-line-south" />
      <div className="stop-line stop-line-east" /><div className="stop-line stop-line-west" />
      <div className="intersection-core"><span className="core-center" /><span className="core-ring" /></div>
      {DIRECTIONS.map((direction) => {
        const signalColor = signalColorFor(state, direction)
        return (
          <div
            className={`sim-approach approach-${direction.toLowerCase()}${signalColor === 'green' ? ' approach-go' : ''}`}
            data-signal-direction={direction}
            data-signal-color={signalColor}
            key={direction}
          >
            <div className="approach-info"><strong>{direction}</strong><span>{counts[direction]} queued · {signalColor}</span></div>
          </div>
        )
      })}
      <div className="signal-layer">
        {DIRECTIONS.map((direction) => {
          const signalColor = signalColorFor(state, direction)
          const signalIsActive = direction === state.activeDirection && state.signalPhase !== 'all-red'
          const countdown = state.signalPhase === 'all-red'
            ? `CLEAR ${state.remainingTime}s`
            : signalIsActive
              ? `${state.remainingTime}s`
              : 'STOP'
          return (
            <div
              className={`signal-control signal-${direction.toLowerCase()}`}
              style={signalPosition(direction)}
              role="group"
              aria-label={`${direction} approach signal ${signalColor}. ${countdown}.`}
              data-signal-direction={direction}
              data-signal-color={signalColor}
              key={direction}
            >
              <div className="signal-head" aria-hidden="true">
                {['red', 'yellow', 'green'].map((color) => <SignalLamp color={color} active={signalColor === color} key={color} />)}
              </div>
              <span className={`approach-countdown countdown-${signalColor}${state.signalPhase === 'all-red' ? ' countdown-clear' : ''}`}>{countdown}</span>
            </div>
          )
        })}
      </div>
      <div className="vehicle-layer" aria-label="Simulated vehicle positions">
        {DIRECTIONS.flatMap((direction) => state.vehicleQueues[direction].map((vehicle) => {
          return (
            <span
              className={`vehicle vehicle-type-${vehicle.type} vehicle-direction-${direction.toLowerCase()}`}
              style={vehiclePosition(direction, vehicle.progress)}
              role="img"
              aria-label={`Simulated ${vehicle.type}, ${direction} approach${vehicle.entered ? ' crossing' : ' waiting at signal'}`}
              data-vehicle-direction={direction}
              data-vehicle-id={vehicle.id}
              data-entered={vehicle.entered}
              key={vehicle.id}
            />
          )
        }))}
        {state.intersectionAmbulance && !state.intersectionAmbulance.completed && (
          <span
            className={`vehicle vehicle-type-ambulance vehicle-direction-${state.intersectionAmbulance.direction.toLowerCase()}${state.ambulanceGranted ? ' ambulance-moving' : ''}`}
            style={vehiclePosition(state.intersectionAmbulance.direction, state.intersectionAmbulance.progress, true)}
            role="img"
            aria-label={`Simulated ambulance, ${state.intersectionAmbulance.direction} approach, ${state.intersectionAmbulance.entered ? 'crossing' : 'waiting for green'}`}
            data-vehicle-direction={state.intersectionAmbulance.direction}
            data-entered={state.intersectionAmbulance.entered}
          />
        )}
      </div>
      {!state.simulationRunning && <div className="intersection-paused"><span>SIMULATION PAUSED</span></div>}
    </div>
  )
}

export default function TrafficSimulator() {
  const { state, dispatch } = useTrafficSimulation()
  const { city } = useCity()
  const roadQueueCounts = { North: 0, East: 0, South: 0, West: 0 }
  state.roadVehicles.forEach((vehicle) => {
    if (vehicle.toNode !== 'B' || vehicle.waitSeconds <= 0) return
    const direction = ambulanceApproachForNode(vehicle.fromNode, vehicle.toNode, city)
    if (direction) roadQueueCounts[direction] += 1
  })
  const counts = Object.fromEntries(DIRECTIONS.map((direction) => [
    direction,
    state.vehicleQueues[direction].filter((vehicle) => !vehicle.entered).length + roadQueueCounts[direction],
  ]))
  const nextDirection = state.ambulancePending ? state.emergencyDirection : chooseNextDirection(state)
  const ambulanceBusy = Boolean(state.emergencyDirection || (state.ambulanceJourney && !state.ambulanceJourney.completed))

  return (
    <div className="traffic-simulator">
      <section className="sim-page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-pulse" /> SIGNAL CONTROL <span className="eyebrow-divider">/</span> {city.name.toUpperCase()} DEMO</div>
          <h1>Traffic signal simulator<span>.</span></h1>
          <p className="welcome-subtitle">Model safe signal timing and left-hand traffic at a simplified {city.intersections.B.name} intersection.</p>
        </div>
        <div className={`sim-status-pill${state.simulationRunning ? ' sim-status-running' : ''}`}><span />{state.simulationRunning ? 'SIMULATION RUNNING' : 'SIMULATION PAUSED'}</div>
      </section>

      <section className="sim-control-bar panel">
        <div className="sim-mode-control">
          <span className="sim-control-label">CONTROL MODE</span>
          <div className="sim-mode-tabs" role="group" aria-label="Signal control mode">
            <button className={state.mode === 'adaptive' ? 'selected' : ''} onClick={() => dispatch({ type: 'SET_MODE', mode: 'adaptive' })}>Adaptive <span>AI</span></button>
            <button className={state.mode === 'fixed' ? 'selected' : ''} onClick={() => dispatch({ type: 'SET_MODE', mode: 'fixed' })}>Fixed-time</button>
          </div>
        </div>
        <div className="sim-control-divider" />
        <div className="sim-control-description"><span className="sim-mode-dot" /><span><strong>{state.mode === 'adaptive' ? 'Density-responsive timing' : '15-second fixed cycles'}</strong><small>{state.mode === 'adaptive' ? `Green phases adapt from ${MIN_GREEN}–${MAX_GREEN}s based on queue demand` : 'Each approach receives an equal 15-second green phase'}</small></span></div>
        <div className="sim-transport">
          <button className="sim-reset-button" onClick={() => dispatch({ type: 'RESET' })} aria-label="Reset simulation">↺</button>
          {state.simulationRunning
            ? <button className="sim-main-button sim-pause-button" onClick={() => dispatch({ type: 'PAUSE' })}><span>Ⅱ</span> Pause</button>
            : <button className="sim-main-button" onClick={() => dispatch({ type: 'START' })}><span>▶</span> Start simulation</button>}
        </div>
      </section>

      <section className="sim-primary-grid">
        <article className="panel sim-map-panel">
          <div className="sim-panel-head">
            <div><div className="section-kicker">SIMULATED INTERSECTION</div><h2>{city.intersections.B.name} <span className="live-pill"><i /> DEMO</span></h2></div>
            <div className="sim-intersection-id"><IconGlyph /> SIM-INT-01</div>
          </div>
          <Intersection state={state} counts={counts} city={city} />
          <div className="sim-map-footer"><span><i className="vehicle-legend" /> Indian vehicle mix · left-hand traffic</span><span><i className="lamp-legend" /> {state.signalPhase === 'all-red' ? `ALL-RED CLEARANCE · ${state.remainingTime}s` : `${state.activeDirection.toUpperCase()} ${state.signalPhase.toUpperCase()} · ${state.remainingTime}s`}</span><span className="safety-note"><span /> Conflict-free phasing enabled</span></div>
        </article>

        <aside className="sim-side-stack">
          <article className="panel sim-density-panel">
            <div className="sim-panel-head"><div><div className="section-kicker">DEMAND INPUTS</div><h2>Traffic density</h2></div><span className="sim-unit-pill">0–100%</span></div>
            <div className="density-list">
              {DIRECTIONS.map((direction) => <label className="density-control" key={direction}>
                <span className={`density-direction-icon density-${direction.toLowerCase()}`}>{direction.slice(0, 1)}</span>
                <span className="density-main"><span className="density-title"><strong>{direction}</strong><span>{counts[direction]} vehicles</span><b>{state.densities[direction]}%</b></span><input type="range" min="0" max="100" value={state.densities[direction]} style={{ '--range-value': `${state.densities[direction]}%` }} aria-label={`${direction} traffic density`} onChange={(event) => dispatch({ type: 'SET_DENSITY', direction, value: Number(event.target.value) })} /></span>
              </label>)}
            </div>
            <div className="density-footnote"><span className="tiny-dot dot-cyan" /> Adjust demand to rebalance adaptive green time</div>
          </article>

          <article className="panel sim-ambulance-panel">
            <div className="sim-panel-head"><div><div className="section-kicker">EMERGENCY PREEMPTION</div><h2>Ambulance priority</h2></div><span className={`ambulance-status${ambulanceBusy ? ' ambulance-status-live' : ''}`}><i />{state.emergencyDirection ? (state.ambulancePending ? 'EN ROUTE' : state.ambulanceGranted && state.signalPhase === 'green' ? 'ACTIVE' : 'CLEARING') : ambulanceBusy ? 'EN ROUTE' : 'STANDBY'}</span></div>
            <p>Select the incoming approach. The controller clears safely before granting priority.</p>
            <div className="sim-ambulance-config">
              <label>DESTINATION
                <select value={state.ambulanceDestination} disabled={ambulanceBusy} onChange={(event) => dispatch({ type: 'SET_AMBULANCE_CONFIG', destinationNode: event.target.value })}>
                  {city.intersectionIds.filter((id) => id !== 'B').map((id) => <option value={id} key={id}>{id} · {city.intersections[id].name}</option>)}
                </select>
              </label>
              <label>SPEED <strong>{state.ambulanceSpeedKph} km/h</strong>
                <input type="range" min="20" max="80" step="5" value={state.ambulanceSpeedKph} disabled={ambulanceBusy} onChange={(event) => dispatch({ type: 'SET_AMBULANCE_CONFIG', speedKph: Number(event.target.value) })} />
              </label>
            </div>
            <div className="ambulance-directions">{DIRECTIONS.map((direction) => <button key={direction} disabled={ambulanceBusy} className={state.emergencyDirection === direction ? 'ambulance-selected' : ''} onClick={() => dispatch({ type: 'REQUEST_AMBULANCE', direction })}><span>✚</span>{direction}</button>)}</div>
            {state.emergencyDirection && <div className="ambulance-live-note"><span className="ambulance-live-dot" /> Ambulance {state.ambulancePending ? `approaching from ${state.emergencyDirection}` : state.ambulanceGranted && state.signalPhase === 'green' ? `crossing from ${state.emergencyDirection}` : `clearing ${state.emergencyDirection} approach`}</div>}
            {state.ambulanceJourney && !state.ambulanceJourney.completed && <div className="ambulance-live-note"><span className="ambulance-live-dot" /> En route · {state.ambulanceJourney.progressKm.toFixed(2)} / {state.ambulanceJourney.totalDistanceKm.toFixed(1)} km</div>}
          </article>
        </aside>
      </section>

      <section className="sim-secondary-grid">
        <article className="panel sim-comparison-panel">
          <div className="sim-panel-head"><div><div className="section-kicker">PLAN COMPARISON</div><h2>Fixed-time vs adaptive</h2></div><span className="comparison-badge"><span /> ACTIVE SIMULATION</span></div>
          <p className="sim-comparison-copy">Green allocation by approach using current vehicle density.</p>
          <div className="comparison-table">
            <div className="comparison-row comparison-table-head"><span>APPROACH</span><span>DENSITY</span><span>FIXED</span><span>ADAPTIVE</span></div>
            {DIRECTIONS.map((direction) => {
              const adaptiveTime = greenDuration(state.densities[direction])
              return <div className={`comparison-row${direction === nextDirection ? ' comparison-next' : ''}`} key={direction}><span className="comparison-direction"><i className={`direction-status direction-${direction.toLowerCase()}`} />{direction}{direction === nextDirection && <b>NEXT</b>}</span><span>{state.densities[direction]}%</span><span className="fixed-bar-cell"><i style={{ width: `${(FIXED_GREEN / MAX_GREEN) * 100}%` }} />{FIXED_GREEN}s</span><span className="adaptive-bar-cell"><i style={{ width: `${(adaptiveTime / MAX_GREEN) * 100}%` }} />{adaptiveTime}s</span></div>
            })}
          </div>
          <div className="comparison-legend"><span><i className="fixed-legend" /> Fixed cycle</span><span><i className="adaptive-legend" /> Adaptive · {MIN_GREEN}–{MAX_GREEN}s bounded</span></div>
        </article>

        <article className="panel sim-log-panel">
          <div className="sim-panel-head"><div><div className="section-kicker">AUDIT TRAIL</div><h2>Workflow automation logs</h2></div><span className="log-count">{state.logs.length.toString().padStart(2, '0')} EVENTS</span></div>
          <div className="automation-log-list" aria-live="polite">
            {state.logs.map((entry) => <div className={`automation-log log-${entry.type}`} key={entry.id}><span className="log-marker"><i /></span><div className="log-copy"><strong>{entry.title}</strong><p>{entry.detail}</p></div><time>{entry.time}</time></div>)}
          </div>
          <div className="log-footer"><span className="tiny-dot dot-green" /> Decisions are timestamped and retained for this session</div>
        </article>
      </section>

      <footer className="dashboard-footer"><span>SMARTFLOW <b>AI</b> <i>·</i> SIGNAL CONTROL SIMULATOR</span><span><i className="tiny-dot dot-green" /> Safety interlocks active <em>·</em> Yellow + all-red clearance enforced</span></footer>
    </div>
  )
}

function IconGlyph() {
  return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z" /><path d="M9 3v15m6-12v15" /></svg>
}
