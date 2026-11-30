import Capacitor
import Foundation
import NearbyConnections

final class ThreefoldBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(ThreefoldNearbyPlugin())
    }
}

@objc(ThreefoldNearbyPlugin)
final class ThreefoldNearbyPlugin: CAPPlugin, CAPBridgedPlugin,
    AdvertiserDelegate, DiscovererDelegate, ConnectionManagerDelegate {
    let identifier = "ThreefoldNearbyPlugin"
    let jsName = "ThreefoldNearby"
    let pluginMethods: [CAPPluginMethod] = ["start", "connect", "verify", "send", "stop"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }

    private let service = "com.kpok.threefold.nearby"
    private let context = Data("Threefold".utf8)
    private var manager: ConnectionManager?
    private var advertiser: Advertiser?
    private var discoverer: Discoverer?
    private var endpoint: EndpointID?
    private var known = Set<EndpointID>()
    private var verification: ((Bool) -> Void)?
    private var connected = false

    private func clear() {
        let prior = manager
        let peer = endpoint
        let reject = verification
        manager = nil
        endpoint = nil
        verification = nil
        connected = false
        known.removeAll()
        advertiser?.stopAdvertising()
        discoverer?.stopDiscovery()
        advertiser = nil
        discoverer = nil
        reject?(false)
        if let peer { prior?.disconnect(from: peer) }
    }

    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let role = call.getString("role"), role == "host" || role == "guest" else {
                call.reject("Invalid Nearby role")
                return
            }
            self.clear()
            let manager = ConnectionManager(serviceID: self.service, strategy: .pointToPoint)
            manager.delegate = self
            self.manager = manager
            let complete: (Error?) -> Void = { error in
                DispatchQueue.main.async {
                    guard self.manager === manager else {
                        call.reject("Nearby session ended")
                        return
                    }
                    if error == nil { call.resolve() }
                    else {
                        self.clear()
                        call.reject("Nearby session could not start")
                    }
                }
            }
            if role == "host" {
                let advertiser = Advertiser(connectionManager: manager)
                advertiser.delegate = self
                self.advertiser = advertiser
                advertiser.startAdvertising(using: self.context, completionHandler: complete)
            } else {
                let discoverer = Discoverer(connectionManager: manager)
                discoverer.delegate = self
                self.discoverer = discoverer
                discoverer.startDiscovery(completionHandler: complete)
            }
        }
    }

    @objc func connect(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let id = call.getString("endpointId"), self.known.contains(id),
                  self.endpoint == nil, let discoverer = self.discoverer else {
                call.reject("Nearby endpoint is unavailable")
                return
            }
            self.endpoint = id
            discoverer.requestConnection(to: id, using: self.context) { error in
                DispatchQueue.main.async {
                    if error == nil { call.resolve() }
                    else {
                        if self.discoverer === discoverer && self.endpoint == id { self.endpoint = nil }
                        call.reject("Nearby connection could not be requested")
                    }
                }
            }
        }
    }

    @objc func verify(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let id = call.getString("endpointId"), id == self.endpoint,
                  let reply = self.verification else {
                call.reject("No matching Nearby verification")
                return
            }
            self.verification = nil
            reply(call.getBool("accept") == true)
            call.resolve()
        }
    }

    @objc func send(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.connected, let id = self.endpoint, let manager = self.manager,
                  let message = call.getString("data"), !message.isEmpty, message.utf8.count <= 512 else {
                call.reject("Nearby message cannot be sent")
                return
            }
            _ = manager.send(Data(message.utf8), to: [id]) { error in
                if error == nil { call.resolve() }
                else { call.reject("Nearby send failed") }
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.clear()
            call.resolve()
        }
    }

    func discoverer(_ discoverer: Discoverer, didFind endpointID: EndpointID, with context: Data) {
        DispatchQueue.main.async {
            guard self.discoverer === discoverer, self.known.count < 20,
                  self.known.insert(endpointID).inserted else { return }
            self.notifyListeners("found", data: ["endpointId": endpointID])
        }
    }

    func discoverer(_ discoverer: Discoverer, didLose endpointID: EndpointID) {
        DispatchQueue.main.async {
            guard self.discoverer === discoverer else { return }
            self.known.remove(endpointID)
            self.notifyListeners("lost", data: ["endpointId": endpointID])
        }
    }

    func advertiser(_ advertiser: Advertiser, didReceiveConnectionRequestFrom endpointID: EndpointID,
                    with context: Data, connectionRequestHandler: @escaping (Bool) -> Void) {
        DispatchQueue.main.async {
            guard self.advertiser === advertiser, self.endpoint == nil else {
                connectionRequestHandler(false)
                return
            }
            self.endpoint = endpointID
            connectionRequestHandler(true)
        }
    }

    func connectionManager(_ manager: ConnectionManager, didReceive verificationCode: String,
                           from endpointID: EndpointID, verificationHandler: @escaping (Bool) -> Void) {
        DispatchQueue.main.async {
            guard self.manager === manager, self.endpoint == endpointID, self.verification == nil else {
                verificationHandler(false)
                return
            }
            self.verification = verificationHandler
            self.notifyListeners("verify", data: ["endpointId": endpointID, "code": verificationCode])
        }
    }

    func connectionManager(_ manager: ConnectionManager, didChangeTo state: ConnectionState, for endpointID: EndpointID) {
        DispatchQueue.main.async {
            guard self.manager === manager, self.endpoint == endpointID else { return }
            switch state {
            case .connecting:
                break
            case .connected:
                self.connected = true
                self.advertiser?.stopAdvertising()
                self.discoverer?.stopDiscovery()
                self.notifyListeners("connected", data: ["endpointId": endpointID])
            case .disconnected, .rejected:
                self.clear()
                self.notifyListeners("disconnected", data: ["endpointId": endpointID])
            }
        }
    }

    func connectionManager(_ manager: ConnectionManager, didReceive data: Data,
                           withID payloadID: PayloadID, from endpointID: EndpointID) {
        DispatchQueue.main.async {
            guard self.manager === manager, self.connected, self.endpoint == endpointID,
                  data.count <= 512, let message = String(data: data, encoding: .utf8) else { return }
            self.notifyListeners("message", data: ["endpointId": endpointID, "data": message])
        }
    }
    func connectionManager(_ manager: ConnectionManager, didReceive stream: InputStream,
                           withID payloadID: PayloadID, from endpointID: EndpointID,
                           cancellationToken token: NearbyConnections.CancellationToken) {
        stream.close()
    }

    func connectionManager(_ manager: ConnectionManager, didStartReceivingResourceWithID payloadID: PayloadID,
                           from endpointID: EndpointID, at localURL: URL, withName name: String,
                           cancellationToken token: NearbyConnections.CancellationToken) {
        try? FileManager.default.removeItem(at: localURL)
    }

    func connectionManager(_ manager: ConnectionManager, didReceiveTransferUpdate update: TransferUpdate,
                           from endpointID: EndpointID, forPayload payloadID: PayloadID) {
        switch update {
        case .failure, .canceled:
            DispatchQueue.main.async {
                guard self.manager === manager, self.endpoint == endpointID else { return }
                self.clear()
                self.notifyListeners("disconnected", data: ["endpointId": endpointID])
            }
        default:
            break
        }
    }
}
