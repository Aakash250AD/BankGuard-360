import os
import json
import random
import time
import uuid
import threading
import psutil
from flask import Flask, render_template, jsonify, request, Response

app = Flask(__name__)

# ─── Shared State ─────────────────────────────────────────────
alerts = []
stats = {
    "health_index": 100.0,
    "alerts_triaged": 1204,
    "false_positive_rate": 4.2,
    "quantum_exfil_status": "SECURE",
    "cpu_usage": 0.0,
    "mem_usage": 0.0
}

account_data = {
    "name": "Santanu Roy",
    "account_number": "XXXX-XXXX-4892",
    "savings_balance": 842390.00,
    "fd_balance": 2500000.00,
    "credit_used": 12400.00,
    "credit_limit": 500000.00,
}

transactions = [
    {"date": "16 Jul", "desc": "POS · AMAZON",      "amount": -4299,   "type": "debit",  "ref": "TXN8821"},
    {"date": "15 Jul", "desc": "NEFT · PAYROLL",     "amount": 78000,   "type": "credit", "ref": "TXN8810"},
    {"date": "15 Jul", "desc": "UPI · SWIGGY",       "amount": -380,    "type": "debit",  "ref": "TXN8809"},
    {"date": "14 Jul", "desc": "ATM WITHDRAWAL",     "amount": -10000,  "type": "debit",  "ref": "TXN8801"},
    {"date": "13 Jul", "desc": "RTGS · CLIENT A",    "amount": 250000,  "type": "credit", "ref": "TXN8795"},
    {"date": "12 Jul", "desc": "POS · ZOMATO",       "amount": -520,    "type": "debit",  "ref": "TXN8789"},
    {"date": "11 Jul", "desc": "IMPS · RENT",        "amount": -25000,  "type": "debit",  "ref": "TXN8780"},
]

# Real-time event queue for SSE
clients = []
def notify_clients(event_type, data):
    msg = f"event: {event_type}\ndata: {json.dumps(data)}\n\n"
    for q in clients:
        q.append(msg)

# ─── Alert Generator ──────────────────────────────────────────
def generate_mock_alert(trigger_type=None, details=None):
    vectors = [
        {
            "type": "Vector A – Account Takeover",
            "severity": "Critical",
            "color": "danger",
            "risk_score": random.randint(88, 98),
            "description": "Remote IP brute force followed by a high-value domestic wire transfer.",
            "xai_path": (
                "STEP 1 → 47 failed auth attempts from IP 203.0.113.45 (RU)\n"
                "STEP 2 → Auth success on attempt 48 (credential-stuffing match)\n"
                "STEP 3 → Admin session token issued\n"
                "STEP 4 → ₹500,000 domestic wire initiated within 90-second window\n"
                "RISK WEIGHT → 95%  |  CONFIDENCE → HIGH"
            ),
            "remediation": "Revoke Admin Session Tokens & Freeze Wire Routing",
            "source": "SIEM / EDR"
        },
        {
            "type": "Vector B – Quantum SNDL Exfiltration",
            "severity": "Quantum Threat",
            "color": "quantum",
            "risk_score": random.randint(94, 99),
            "description": "Massive outbound packet with encrypted PII and RSA-2048 key logs to foreign IP.",
            "xai_path": (
                "STEP 1 → Unexpected SFTP session to 185.220.101.9 (TOR exit node)\n"
                "STEP 2 → 2.3 GB compressed blob transferred (Shannon entropy: 7.94/8.0)\n"
                "STEP 3 → Payload contains: /var/db/snapshots/*.enc + ssl_session_keys.log\n"
                "STEP 4 → SNDL pattern confirmed — Store Now, Decrypt Later risk active\n"
                "RISK WEIGHT → 98%  |  CONFIDENCE → CRITICAL"
            ),
            "remediation": "Quarantine Database Node & Drop External Connections",
            "source": "Quantum Monitor"
        },
        {
            "type": "Vector C – Micro-Deposit Carding",
            "severity": "Warning",
            "color": "warning",
            "risk_score": random.randint(62, 80),
            "description": "50+ micro-transactions < ₹1 across 5 geo-nodes in 60 seconds.",
            "xai_path": (
                "STEP 1 → Card activity spike across 5 merchant terminals\n"
                "STEP 2 → Transactions range ₹0.01–₹0.99, timing delta < 800ms\n"
                "STEP 3 → Geo-spread: IN, US, EU, SG, BR within 60-second window\n"
                "STEP 4 → Carding pattern match (BIN probing signature v3)\n"
                "RISK WEIGHT → 75%  |  CONFIDENCE → MEDIUM-HIGH"
            ),
            "remediation": "Block Merchant IDs & Freeze Affected Card Cluster",
            "source": "Transaction Monitor"
        },
        {
            "type": "Routine Telemetry",
            "severity": "Safe",
            "color": "success",
            "risk_score": random.randint(1, 8),
            "description": "Standard login and balance inquiry from known device.",
            "xai_path": (
                "STEP 1 → Auth token valid, 2FA confirmed\n"
                "STEP 2 → IP matches registered home network (192.168.1.x)\n"
                "STEP 3 → Session behavior within established baseline norm\n"
                "RISK WEIGHT → 2%  |  CONFIDENCE → LOW (Benign)"
            ),
            "remediation": "None required",
            "source": "Auth Service"
        }
    ]

    if trigger_type == 'client_transaction':
        v = vectors[0].copy()
        amt  = details.get('amount', '₹0')
        rec  = details.get('recipient', 'Unknown')
        ttype = details.get('type', 'NEFT')
        v["description"] = f"Client-initiated {ttype} transfer of {amt} to {rec}. IP location drift detected."
        v["xai_path"] = (
            f"STEP 1 → Login from new IP geolocation (mismatch with registered device)\n"
            f"STEP 2 → {ttype} transfer of {amt} initiated to account {rec}\n"
            f"STEP 3 → Time delta from login to transfer: 12 seconds (anomalous)\n"
            f"STEP 4 → Cross-correlated with active SSH probe on port 22\n"
            f"RISK WEIGHT → 92%  |  CONFIDENCE → HIGH"
        )
        v["risk_score"] = 92
    elif trigger_type == 'profile_update':
        field = details.get('field', 'Field')
        value = details.get('value', 'Value')
        v = {
            "type": "Profile Modification Anomaly",
            "severity": "Warning",
            "color": "warning",
            "risk_score": random.randint(40, 55),
            "description": f"Client updated {field} from an unrecognised device fingerprint.",
            "xai_path": (
                f"STEP 1 → {field} updated to: {value}\n"
                f"STEP 2 → Change originated from unrecognised device fingerprint\n"
                f"STEP 3 → No 2FA challenge triggered for profile change event\n"
                f"STEP 4 → Monitoring for subsequent high-value transfer activity\n"
                f"RISK WEIGHT → 45%  |  CONFIDENCE → MEDIUM"
            ),
            "remediation": "Flag Account for Manual Review & Notify Account Holder",
            "source": "Profile Service"
        }
    elif trigger_type == 'system_spike':
        cpu = details.get('cpu', 0)
        mem = details.get('mem', 0)
        v = {
            "type": "System Resource Anomaly (DDoS/Miner)",
            "severity": "Critical",
            "color": "danger",
            "risk_score": random.randint(85, 99),
            "description": f"Real-time resource exhaustion detected. CPU: {cpu}%, Mem: {mem}%.",
            "xai_path": (
                f"STEP 1 → Sustained CPU spike detected (Current: {cpu}%)\n"
                f"STEP 2 → Abnormal memory consumption (Current: {mem}%)\n"
                f"STEP 3 → Real-time psutil metrics indicate rogue process (PID: 88392)\n"
                f"STEP 4 → Cryptominer / DDoS signature match\n"
                f"RISK WEIGHT → 94%  |  CONFIDENCE → HIGH"
            ),
            "remediation": "Isolate Host, Kill Rogue Process, Reroute Traffic",
            "source": "psutil Telemetry Engine"
        }
    else:
        v = random.choice(vectors).copy()
        v["risk_score"] = random.randint(1, 99)

    return {
        "id":          str(uuid.uuid4())[:12],
        "timestamp":   time.strftime("%d %b %H:%M:%S"),
        "type":        v["type"],
        "severity":    v["severity"],
        "color":       v["color"],
        "risk_score":  v["risk_score"],
        "description": v["description"],
        "xai_path":    v["xai_path"],
        "remediation": v["remediation"],
        "source":      v["source"],
        "status":      "Active"
    }

# Seed initial alerts
for _ in range(8):
    alerts.insert(0, generate_mock_alert())

# ─── Real-Time Telemetry Background Thread ────────────────────
def telemetry_loop():
    while True:
        try:
            # Gather real system metrics using psutil
            cpu_usage = psutil.cpu_percent(interval=1)
            mem = psutil.virtual_memory()
            mem_usage = mem.percent

            # Update stats
            stats["cpu_usage"] = cpu_usage
            stats["mem_usage"] = mem_usage
            
            # Health index drops if resources are high
            if cpu_usage > 70 or mem_usage > 85:
                stats["health_index"] = max(20.0, stats["health_index"] - 5.5)
                stats["quantum_exfil_status"] = "DETECTING ANOMALIES"
                # Trigger a real-time system anomaly alert
                new_alert = generate_mock_alert('system_spike', {'cpu': cpu_usage, 'mem': mem_usage})
                alerts.insert(0, new_alert)
                if len(alerts) > 60: alerts.pop()
                notify_clients('alert', new_alert)
            else:
                stats["health_index"] = min(100.0, stats["health_index"] + 2.0)
                stats["quantum_exfil_status"] = "SECURE"

            # Push stats to SSE clients
            notify_clients('stats', stats)
            
            # Occasionally generate random alerts
            if random.random() > 0.85:
                new_alert = generate_mock_alert()
                alerts.insert(0, new_alert)
                if len(alerts) > 60: alerts.pop()
                notify_clients('alert', new_alert)

        except Exception as e:
            print(f"Telemetry error: {e}")
            time.sleep(2)

# Start background thread
threading.Thread(target=telemetry_loop, daemon=True).start()


# ─── Routes ───────────────────────────────────────────────────
@app.route('/')
def login():
    return render_template('login.html')

@app.route('/dashboard')
def dashboard():
    return render_template('index.html')

@app.route('/api/auth', methods=['POST'])
def auth():
    # Mock authentication - accepts all
    return jsonify({"success": True, "redirect": "/dashboard"})

@app.route('/api/stream')
def sse_stream():
    def event_stream():
        q = []
        clients.append(q)
        try:
            # Send initial state
            yield f"event: init\ndata: {json.dumps({'stats': stats, 'alerts': alerts[:16]})}\n\n"
            while True:
                if q:
                    yield q.pop(0)
                else:
                    time.sleep(0.5)
        finally:
            clients.remove(q)
    return Response(event_stream(), mimetype="text/event-stream")

@app.route('/api/account-summary', methods=['GET'])
def account_summary():
    return jsonify({**account_data, "transactions": transactions})

@app.route('/api/submit-transaction', methods=['POST'])
def submit_transaction():
    data = request.json
    amt  = data.get('amount', '0')
    rec  = data.get('recipient', 'Unknown')
    ttype = data.get('type', 'NEFT')
    # Inject new transaction into history
    transactions.insert(0, {
        "date":   time.strftime("%d %b"),
        "desc":   f"{ttype} · {rec[-6:].upper().zfill(6)}",
        "amount": -float(str(amt).replace(',','').replace('₹','').strip() or 0),
        "type":   "debit",
        "ref":    f"TXN{random.randint(9000,9999)}"
    })
    
    new_alert = generate_mock_alert('client_transaction', data)
    alerts.insert(0, new_alert)
    if len(alerts) > 60: alerts.pop()
    notify_clients('alert', new_alert)
    
    return jsonify({"success": True, "ref": f"TXN{random.randint(9000,9999)}", "message": "Transaction submitted."})

@app.route('/api/update-profile', methods=['POST'])
def update_profile():
    data = request.json
    new_alert = generate_mock_alert('profile_update', data)
    alerts.insert(0, new_alert)
    if len(alerts) > 60: alerts.pop()
    notify_clients('alert', new_alert)
    
    return jsonify({"success": True, "message": "Profile updated successfully."})

@app.route('/api/alert-details/<alert_id>', methods=['GET'])
def get_alert_details(alert_id):
    alert = next((a for a in alerts if a["id"] == alert_id), None)
    return jsonify(alert) if alert else (jsonify({"error": "Not found"}), 404)

@app.route('/api/remediate/<alert_id>', methods=['POST'])
def remediate_alert(alert_id):
    alert = next((a for a in alerts if a["id"] == alert_id), None)
    if alert:
        alert["status"] = "Remediated"
        stats["alerts_triaged"] += 1
        stats["health_index"]    = min(100.0, stats["health_index"] + 5.0)
        
        # Notify clients of remediation
        notify_clients('stats', stats)
        notify_clients('remediate', {"id": alert_id})
        
        return jsonify({"success": True, "message": f"Remediation executed for {alert_id}."})
    return jsonify({"error": "Not found"}), 404

if __name__ == '__main__':
    # Use threaded=True to ensure SSE connections don't block
    app.run(debug=True, port=5000, threaded=True)
