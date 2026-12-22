"""
Lightweight Local SIP Registrar & Proxy (UDP :5060)
-------------------------------------------------
Allows Windows MicroSIP (ext 1001) and Mobile Linphone (ext 1002) to
register and call each other over local Wi-Fi without Asterisk/Docker.
"""

import asyncio
import hashlib
import ipaddress
import json
import os
import re
import secrets
import socket
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Optional, Tuple

REGISTRATIONS_CACHE = Path(__file__).resolve().parent / "sip_registrations.json"
SIP_REALM = "auralis.local"


def _is_lan_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str)
        return ip.is_private or ip.is_loopback
    except ValueError:
        return False


def _load_sip_users() -> Dict[str, str]:
    """Parse AURALIS_SIP_USERS='1001:pass1,1002:pass2' for optional Digest auth."""
    raw = os.getenv("AURALIS_SIP_USERS", "").strip()
    users: Dict[str, str] = {}
    for entry in raw.split(","):
        if ":" in entry:
            u, p = entry.split(":", 1)
            u, p = u.strip(), p.strip()
            if u and p:
                users[u] = p
    return users


def _parse_digest_header(auth_header: str) -> Dict[str, str]:
    params: Dict[str, str] = {}
    for k, qv, uv in re.findall(r'(\w+)=(?:"([^"]*)"|([^\s,]+))', auth_header or ""):
        params[k.lower()] = qv if qv != "" else uv
    return params


def _verify_digest_auth(method: str, auth_header: str, password: str, valid_nonces: set[str]) -> bool:
    if not auth_header.lower().startswith("digest"):
        return False
    p = _parse_digest_header(auth_header)
    username = p.get("username", "")
    realm = p.get("realm", "")
    nonce = p.get("nonce", "")
    uri = p.get("uri", "")
    response = p.get("response", "").lower()
    if not (username and realm and nonce and uri and response):
        return False
    if nonce not in valid_nonces:
        return False
    ha1 = hashlib.md5(f"{username}:{realm}:{password}".encode("utf-8")).hexdigest()
    ha2 = hashlib.md5(f"{method}:{uri}".encode("utf-8")).hexdigest()
    qop = p.get("qop", "")
    if qop == "auth":
        nc = p.get("nc", "")
        cnonce = p.get("cnonce", "")
        expected = hashlib.md5(f"{ha1}:{nonce}:{nc}:{cnonce}:{qop}:{ha2}".encode("utf-8")).hexdigest()
    else:
        expected = hashlib.md5(f"{ha1}:{nonce}:{ha2}".encode("utf-8")).hexdigest()
    return secrets.compare_digest(expected.lower(), response)


@dataclass
class SipRegistration:
    username: str
    addr: Tuple[str, int]       # observed UDP source (ip, port)
    contact: str                # Contact URI from REGISTER
    expires_at: float


def get_local_lan_ip() -> str:
    """Best-effort detection of the active Wi-Fi/LAN IPv4 address."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"


def _extract_user(header_val: str) -> Optional[str]:
    m = re.search(r"sip:([^@;>\s]+)@", header_val, re.IGNORECASE)
    return m.group(1) if m else None


def _parse_sip_message(raw: bytes):
    text = raw.decode("utf-8", errors="replace")
    sep = "\r\n\r\n" if "\r\n\r\n" in text else "\n\n"
    if sep in text:
        head, body = text.split(sep, 1)
    else:
        head, body = text, ""
    lines = re.split(r"\r?\n", head)
    start_line = lines[0] if lines else ""
    headers: Dict[str, list[str]] = {}
    raw_headers: list[Tuple[str, str]] = []
    for line in lines[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            kl = k.strip().lower()
            headers.setdefault(kl, []).append(v.strip())
            raw_headers.append((k.strip(), v.strip()))
    return start_line, headers, raw_headers, body


def _first_hdr(headers: Dict[str, list[str]], *names: str) -> str:
    for n in names:
        vals = headers.get(n.lower())
        if vals:
            return vals[0]
    return ""


def _build_response(
    status_line: str,
    headers: Dict[str, list[str]],
    extra_headers: Optional[list[Tuple[str, str]]] = None,
    add_to_tag: bool = True,
) -> bytes:
    lines = [f"SIP/2.0 {status_line}"]
    for via in headers.get("via", []):
        lines.append(f"Via: {via}")
    for name in ("from", "to", "call-id", "cseq"):
        val = _first_hdr(headers, name)
        if val:
            cap = "Call-ID" if name == "call-id" else "CSeq" if name == "cseq" else name.title()
            if add_to_tag and name == "to" and "tag=" not in val.lower():
                val = f"{val};tag=auralis{int(time.time()) % 100000}"
            lines.append(f"{cap}: {val}")
    if extra_headers:
        for k, v in extra_headers:
            lines.append(f"{k}: {v}")
    lines.append("Content-Length: 0")
    return ("\r\n".join(lines) + "\r\n\r\n").encode("utf-8")


def _proxy_branch(call_id: str, client_via: str) -> str:
    """
    Deterministic RFC 3261 branch per INVITE transaction so a subsequent CANCEL
    matches the exact same proxy Via branch as the INVITE.
    """
    m = re.search(r"branch=([^;\s]+)", client_via or "", re.IGNORECASE)
    client_branch = m.group(1) if m else str(int(time.time() * 1000))
    digest = hashlib.sha1(f"{call_id}:{client_branch}".encode("utf-8")).hexdigest()[:12]
    return f"z9hG4bK-auralis-{digest}"


def _patch_via_rport(via_val: str, addr: Tuple[str, int]) -> str:
    """Ensure top client Via carries received=ip and rport=port for symmetric UDP replies."""
    out = re.sub(r";received=[^;\s]+", "", via_val, flags=re.IGNORECASE)
    if re.search(r";rport(?:=\d+)?", out, flags=re.IGNORECASE):
        out = re.sub(r";rport(?:=\d+)?", f";rport={addr[1]}", out, flags=re.IGNORECASE)
    else:
        out = f"{out};rport={addr[1]}"
    return f"{out};received={addr[0]}"


class SipProxyProtocol(asyncio.DatagramProtocol):
    def __init__(self, lan_ip: str, port: int = 5060):
        self.lan_ip = lan_ip
        self.port = port
        self.transport: Optional[asyncio.DatagramTransport] = None
        self.registrations: Dict[str, SipRegistration] = {}
        # Map Call-ID -> (caller_addr, callee_addr) for symmetric response/BYE routing
        self.call_routes: Dict[str, Tuple[Tuple[str, int], Tuple[str, int]]] = {}
        self.auth_enabled: bool = os.getenv("AURALIS_SIP_AUTH", "0").strip() == "1"
        self.sip_users: Dict[str, str] = _load_sip_users()
        self.lan_only: bool = os.getenv("AURALIS_SIP_LAN_ONLY", "1").strip() != "0"
        self._nonces: Dict[str, float] = {}
        self._load_registrations()

    def _issue_nonce(self) -> str:
        now = time.time()
        expired = [n for n, exp in self._nonces.items() if exp < now]
        for n in expired:
            self._nonces.pop(n, None)
        nonce = secrets.token_hex(12)
        self._nonces[nonce] = now + 300.0
        return nonce

    def _load_registrations(self):
        if not REGISTRATIONS_CACHE.exists():
            return
        try:
            data = json.loads(REGISTRATIONS_CACHE.read_text(encoding="utf-8"))
            now = time.time()
            for user, item in data.items():
                if float(item.get("expires_at", 0)) > now:
                    self.registrations[user] = SipRegistration(
                        username=user,
                        addr=(item["ip"], int(item["port"])),
                        contact=item.get("contact", ""),
                        expires_at=float(item["expires_at"]),
                    )
            if self.registrations:
                print(f"[SIP] Restored cached registrations: {list(self.registrations.keys())}")
        except Exception as exc:
            print(f"[SIP] Could not load cached registrations: {exc}")

    def _save_registrations(self):
        try:
            now = time.time()
            payload = {
                u: {
                    "ip": r.addr[0],
                    "port": r.addr[1],
                    "contact": r.contact,
                    "expires_at": r.expires_at,
                }
                for u, r in self.registrations.items()
                if r.expires_at > now
            }
            REGISTRATIONS_CACHE.write_text(json.dumps(payload), encoding="utf-8")
        except Exception:
            pass

    def connection_made(self, transport):
        self.transport = transport

    def active_users(self) -> Dict[str, dict]:
        now = time.time()
        out = {}
        expired = [u for u, r in self.registrations.items() if r.expires_at < now]
        for u in expired:
            del self.registrations[u]
        for u, r in self.registrations.items():
            out[u] = {
                "username": u,
                "ip": r.addr[0],
                "port": r.addr[1],
                "expires_in": max(0, int(r.expires_at - now)),
            }
        return out

    def datagram_received(self, data: bytes, addr: Tuple[str, int]):
        if not self.transport or len(data.strip()) == 0:
            return  # ignore NAT keepalive empty packets

        start_line, headers, raw_headers, body = _parse_sip_message(data)
        if not start_line:
            return

        if start_line.startswith("SIP/2.0"):
            self._handle_response(start_line, headers, raw_headers, body, addr)
        else:
            self._handle_request(start_line, headers, raw_headers, body, addr)

    def _handle_request(self, start_line, headers, raw_headers, body, addr):
        parts = start_line.split()
        if len(parts) < 2:
            return
        method, req_uri = parts[0].upper(), parts[1]

        if self.lan_only and not _is_lan_ip(addr[0]):
            print(f"[SIP] Blocked non-LAN packet from {addr[0]}:{addr[1]}")
            return

        if method == "REGISTER":
            user = _extract_user(_first_hdr(headers, "to", "from"))
            if not user:
                return
            if self.auth_enabled:
                password = self.sip_users.get(user)
                auth_hdr = _first_hdr(headers, "authorization")
                valid_nonces = {n for n, exp in self._nonces.items() if exp >= time.time()}
                if not password or not _verify_digest_auth("REGISTER", auth_hdr, password, valid_nonces):
                    nonce = self._issue_nonce()
                    challenge = f'Digest realm="{SIP_REALM}", nonce="{nonce}", algorithm=MD5, qop="auth"'
                    resp = _build_response("401 Unauthorized", headers, [("WWW-Authenticate", challenge)])
                    print(f"[SIP] 401 Digest challenge sent to ext={user} ({addr[0]}:{addr[1]})")
                    self.transport.sendto(resp, addr)
                    return
            contact = _first_hdr(headers, "contact", "m")
            exp_str = _first_hdr(headers, "expires")
            m_exp = re.search(r"expires=(\d+)", contact, re.IGNORECASE)
            expires = int(m_exp.group(1)) if m_exp else (int(exp_str) if exp_str.isdigit() else 120)

            if expires == 0:
                self.registrations.pop(user, None)
            else:
                expires = min(expires, 120)
                self.registrations[user] = SipRegistration(
                    username=user,
                    addr=addr,
                    contact=contact or f"<sip:{user}@{addr[0]}:{addr[1]}>",
                    expires_at=time.time() + expires,
                )
                print(f"[SIP] Registered ext={user} from {addr[0]}:{addr[1]} (ttl={expires}s)")
            self._save_registrations()

            # Patch rport/received on top Via
            vias = headers.get("via", [])
            if vias:
                headers["via"][0] = f"{vias[0]};received={addr[0]};rport={addr[1]}"

            resp = _build_response(
                "200 OK",
                headers,
                [
                    ("Contact", f"<sip:{user}@{addr[0]}:{addr[1]}>;expires={expires}"),
                    ("Expires", str(expires)),
                ],
            )
            self.transport.sendto(resp, addr)
            return

        if method == "OPTIONS":
            resp = _build_response("200 OK", headers, [("Allow", "INVITE, ACK, CANCEL, BYE, OPTIONS, REGISTER")])
            self.transport.sendto(resp, addr)
            return

        # Route INVITE / ACK / BYE / CANCEL to target user
        target_user = _extract_user(req_uri) or _extract_user(_first_hdr(headers, "to"))
        call_id = _first_hdr(headers, "call-id", "i")
        reg = self.registrations.get(target_user) if target_user else None

        if reg is None or reg.expires_at < time.time():
            if method == "INVITE":
                print(f"[SIP] {method} for offline/unknown ext={target_user}")
                self.transport.sendto(_build_response("404 Not Found", headers), addr)
            return

        if method == "INVITE":
            print(f"[SIP] Call INVITE from {addr[0]}:{addr[1]} -> ext={target_user} ({reg.addr[0]}:{reg.addr[1]})")
            self.call_routes[call_id] = (addr, reg.addr)
            # RFC 3261: 100 Trying must NOT carry a proxy To-tag
            self.transport.sendto(_build_response("100 Trying", headers, add_to_tag=False), addr)
        elif method in ("CANCEL", "BYE", "ACK"):
            print(f"[SIP] {method} from {addr[0]}:{addr[1]} -> ext={target_user} ({reg.addr[0]}:{reg.addr[1]})")
            if method == "BYE":
                self.call_routes.pop(call_id, None)

        # Deterministic proxy Via branch per transaction (critical so CANCEL matches INVITE)
        client_top_via = headers.get("via", [""])[0]
        branch = _proxy_branch(call_id, client_top_via)
        new_lines = [f"{method} sip:{target_user}@{reg.addr[0]}:{reg.addr[1]} SIP/2.0"]
        new_lines.append(f"Via: SIP/2.0/UDP {self.lan_ip}:{self.port};branch={branch};rport")
        patched_first_via = False
        for k, v in raw_headers:
            kl = k.lower()
            if kl == "via" and not patched_first_via:
                v = _patch_via_rport(v, addr)
                patched_first_via = True
            elif kl == "max-forwards":
                try:
                    v = str(max(0, int(v) - 1))
                except ValueError:
                    pass
            elif kl in ("record-route", "route"):
                continue
            new_lines.append(f"{k}: {v}")
        new_lines.append(f"Record-Route: <sip:{self.lan_ip}:{self.port};lr>")

        body_bytes = body.encode("utf-8") if body else b""
        # Recompute Content-Length cleanly
        filtered = [ln for ln in new_lines if not ln.lower().startswith("content-length:")]
        filtered.append(f"Content-Length: {len(body_bytes)}")
        pkt = ("\r\n".join(filtered) + "\r\n\r\n").encode("utf-8") + body_bytes
        self.transport.sendto(pkt, reg.addr)

    def _handle_response(self, start_line, headers, raw_headers, body, addr):
        # Strip our top proxy Via and forward response to the next Via
        vias = headers.get("via", [])
        remaining_vias = vias[1:] if len(vias) > 1 and self.lan_ip in vias[0] else vias
        if not remaining_vias:
            return

        # Extract destination IP/port from next Via
        top_via = remaining_vias[0]
        m = re.search(r"SIP/2\.0/\w+\s+([^:;>\s]+)(?::(\d+))?", top_via, re.IGNORECASE)
        if not m:
            return
        dest_ip = m.group(1)
        dest_port = int(m.group(2)) if m.group(2) else 5060

        # Prefer rport/received if present
        m_rec = re.search(r"received=([^;\s]+)", top_via)
        m_rport = re.search(r"rport=(\d+)", top_via)
        if m_rec:
            dest_ip = m_rec.group(1)
        if m_rport:
            dest_port = int(m_rport.group(1))

        # Fall back to stored call route if caller used a private/NAT Via
        call_id = _first_hdr(headers, "call-id", "i")
        if dest_ip in ("127.0.0.1", "0.0.0.0") and call_id in self.call_routes:
            dest_ip, dest_port = self.call_routes[call_id][0]

        print(f"[SIP] Resp {start_line} from {addr[0]}:{addr[1]} -> {dest_ip}:{dest_port}")

        new_lines = [start_line]
        skipped_first_via = False
        for k, v in raw_headers:
            kl = k.lower()
            if kl == "via" and not skipped_first_via and len(vias) > 1 and self.lan_ip in v:
                skipped_first_via = True
                continue
            if kl == "content-length":
                continue
            new_lines.append(f"{k}: {v}")

        body_bytes = body.encode("utf-8") if body else b""
        new_lines.append(f"Content-Length: {len(body_bytes)}")
        pkt = ("\r\n".join(new_lines) + "\r\n\r\n").encode("utf-8") + body_bytes
        self.transport.sendto(pkt, (dest_ip, dest_port))


class LocalSipServer:
    """Async lifecycle wrapper for FastAPI."""

    def __init__(self, port: int = 5060):
        self.lan_ip = get_local_lan_ip()
        self.port = port
        self.protocol: Optional[SipProxyProtocol] = None
        self.transport: Optional[asyncio.DatagramTransport] = None
        self.error: Optional[str] = None

    async def start(self):
        loop = asyncio.get_running_loop()
        try:
            transport, protocol = await loop.create_datagram_endpoint(
                lambda: SipProxyProtocol(self.lan_ip, self.port),
                local_addr=("0.0.0.0", self.port),
            )
            self.transport = transport
            self.protocol = protocol
            print(f"✅ SIP Registrar/Proxy listening on {self.lan_ip}:{self.port} (UDP)")
        except Exception as exc:
            self.error = str(exc)
            print(f"⚠️ Could not start SIP server on UDP :{self.port}: {exc}")

    def stop(self):
        if self.transport:
            self.transport.close()
            self.transport = None

    def status(self) -> dict:
        return {
            "running": self.transport is not None,
            "lan_ip": self.lan_ip,
            "port": self.port,
            "error": self.error,
            "auth_enabled": self.protocol.auth_enabled if self.protocol else False,
            "lan_only": self.protocol.lan_only if self.protocol else True,
            "registered_users": self.protocol.active_users() if self.protocol else {},
        }
