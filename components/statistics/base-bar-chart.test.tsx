// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@/test/render";

/**
 * recharts mock 전략:
 *  ResponsiveContainer는 jsdom에서 컨테이너 크기 0이라 자식을 렌더하지 않는다.
 *  → recharts 전체를 가벼운 div mock으로 대체하고, 컴포넌트가 자식 element/콜백을
 *    실제로 구성하는지(= 데이터→props 변환, orientation 분기, Cell 매핑, formatter)를 검증.
 *
 *  - ResponsiveContainer/BarChart: children을 그대로 렌더 (분기 JSX 실행 보장)
 *  - XAxis/YAxis: dataKey/type/domain 등 prop을 data-attr로 노출
 *  - Bar: children(Cell) 렌더 + dataKey 노출
 *  - Cell: fill prop을 data-fill로 노출 (colorAccessor 결과 검증)
 *  - Tooltip: formatter를 즉시 호출해 그 반환값을 렌더 (tooltipFormatter 분기 실행)
 */
// JSX는 automatic runtime(react/jsx-runtime)으로 컴파일되므로 factory 내부에서
// React import 없이 사용 가능 (require 금지 룰 회피).
vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children, height }: { children: ReactNode; height: number }) => (
    <div data-testid="responsive" data-height={height}>
      {children}
    </div>
  ),
  BarChart: ({ children, layout }: { children: ReactNode; layout: string }) => (
    <div data-testid="barchart" data-layout={layout}>
      {children}
    </div>
  ),
  XAxis: (props: Record<string, unknown>) => (
    <div
      data-testid="xaxis"
      data-key={String(props.dataKey ?? "")}
      data-type={String(props.type ?? "")}
      data-domain={JSON.stringify(props.domain ?? null)}
    />
  ),
  YAxis: (props: Record<string, unknown>) => (
    <div
      data-testid="yaxis"
      data-key={String(props.dataKey ?? "")}
      data-type={String(props.type ?? "")}
      data-domain={JSON.stringify(props.domain ?? null)}
    />
  ),
  Tooltip: (props: {
    formatter: (v: unknown, n: unknown, p: { payload: unknown }) => unknown;
    labelFormatter: (l: unknown) => unknown;
  }) => {
    // formatter/labelFormatter를 실제 호출해 분기 커버 + 결과를 노출.
    // recharts는 formatter의 3번째 인자로 payload 객체를 넘기고, 그 안의 .payload가
    // 원본 데이터 항목(item)이다. 컴포넌트가 payload.payload를 tooltipFormatter의
    // 2번째 인자(item: T)로 올바르게 forward하는지 검증하기 위해 item 식별 필드를 심는다.
    const formatted = props.formatter(42, "value", {
      payload: { label: "X", value: 42, colorHex: "abc" },
    });
    const label = props.labelFormatter("X");
    return (
      <div data-testid="tooltip" data-label={String(label)}>
        {String(formatted)}
      </div>
    );
  },
  Bar: ({ children, dataKey, name }: { children: ReactNode; dataKey: string; name?: string }) => (
    <div data-testid="bar" data-key={dataKey} data-name={name ?? ""}>
      {children}
    </div>
  ),
  Cell: ({ fill }: { fill: string }) => <div data-testid="cell" data-fill={fill} />,
}));

import { BaseBarChart, type BarChartItem } from "./base-bar-chart";

type Item = BarChartItem & { colorHex?: string };

describe("BaseBarChart", () => {
  const data: Item[] = [
    { label: "A", value: 10, colorHex: "ff0000" },
    { label: "B", value: 20, colorHex: "00ff00" },
  ];

  // [Happy] horizontal (default) — XAxis가 label dataKey
  it("[Happy] horizontal 기본 — XAxis dataKey=label, layout=horizontal", () => {
    render(<BaseBarChart data={data} />);
    expect(screen.getByTestId("barchart").getAttribute("data-layout")).toBe("horizontal");
    expect(screen.getByTestId("xaxis").getAttribute("data-key")).toBe("label");
    expect(screen.getByTestId("bar").getAttribute("data-key")).toBe("value");
  });

  // [Happy] vertical — YAxis가 label category, layout=vertical
  it("[Happy] vertical orientation — YAxis dataKey=label/type=category, layout=vertical", () => {
    render(<BaseBarChart data={data} orientation="vertical" domain={[0, 100]} />);
    expect(screen.getByTestId("barchart").getAttribute("data-layout")).toBe("vertical");
    const yaxis = screen.getByTestId("yaxis");
    expect(yaxis.getAttribute("data-key")).toBe("label");
    expect(yaxis.getAttribute("data-type")).toBe("category");
  });

  // [Boundary] vertical + domain 미지정 → 값 축(XAxis)이 0부터 시작, 최댓값만 자동
  it("[Boundary] vertical orientation + domain 없음 → 값 축이 0부터 시작", () => {
    render(<BaseBarChart data={data} orientation="vertical" />);
    expect(screen.getByTestId("barchart").getAttribute("data-layout")).toBe("vertical");
    // XAxis는 number type (vertical 분기)
    const xaxis = screen.getByTestId("xaxis");
    expect(xaxis.getAttribute("data-type")).toBe("number");
    expect(xaxis.getAttribute("data-domain")).toBe('[0,"auto"]');
  });

  // [Boundary] horizontal + domain 미지정 → 값 축(YAxis)이 0부터 시작.
  // 최솟값을 자동으로 두면 축이 1이나 2에서 시작해 값이 최솟값인 막대가 보이지 않는다.
  it("[Boundary] horizontal orientation + domain 없음 → 값 축이 0부터 시작", () => {
    render(<BaseBarChart data={data} />);
    expect(screen.getByTestId("yaxis").getAttribute("data-domain")).toBe('[0,"auto"]');
  });

  // [Happy] domain 지정 시 값 축에 그대로 전달
  it("[Happy] domain 지정 시 값 축에 그대로 전달", () => {
    render(<BaseBarChart data={data} orientation="vertical" domain={[0, 100]} />);
    expect(screen.getByTestId("xaxis").getAttribute("data-domain")).toBe("[0,100]");
  });

  // [Happy] colorAccessor → Cell fill 매핑 (데이터 수만큼 Cell 생성)
  it("[Happy] colorAccessor 지정 시 data 개수만큼 Cell 렌더 + fill 적용", () => {
    render(<BaseBarChart data={data} colorAccessor={(i) => `#${(i as Item).colorHex}`} />);
    const cells = screen.getAllByTestId("cell");
    expect(cells).toHaveLength(2);
    expect(cells[0].getAttribute("data-fill")).toBe("#ff0000");
    expect(cells[1].getAttribute("data-fill")).toBe("#00ff00");
  });

  // [Happy] tooltipFormatter 적용 → formatter 분기 실행 결과 렌더
  it("[Happy] tooltipFormatter 지정 시 포맷된 값 사용", () => {
    render(<BaseBarChart data={data} tooltipFormatter={(v) => `${v}%`} />);
    expect(screen.getByTestId("tooltip").textContent).toBe("42%");
  });

  // [Happy] tooltipFormatter의 2번째 인자(item) — payload.payload가 그대로 forward되는지 검증.
  // recharts Tooltip이 넘긴 payload.payload({ ..., colorHex: "abc" })가 item으로 들어와야 한다.
  it("[Happy] tooltipFormatter 2번째 인자로 payload.payload(item) forward", () => {
    let receivedItem: Item | undefined;
    render(
      <BaseBarChart
        data={data}
        tooltipFormatter={(v, item) => {
          receivedItem = item;
          // item 필드(colorHex)를 읽어 결과에 반영 → 실제 forward 검증
          return `${v}#${item.colorHex}`;
        }}
      />
    );
    expect(screen.getByTestId("tooltip").textContent).toBe("42#abc");
    expect(receivedItem).toEqual({ label: "X", value: 42, colorHex: "abc" });
  });

  // [Boundary] tooltipFormatter 미지정 → raw value 반환 (else 분기)
  it("[Boundary] tooltipFormatter 없으면 raw value 반환", () => {
    render(<BaseBarChart data={data} />);
    expect(screen.getByTestId("tooltip").textContent).toBe("42");
  });

  // [Happy] valueLabel → Bar name으로 전달. 이름이 없으면 recharts가 툴팁에
  // 데이터 필드명("value")을 그대로 보여 준다.
  it("[Happy] valueLabel 지정 시 Bar name으로 전달 (툴팁에 표시되는 값 이름)", () => {
    render(<BaseBarChart data={data} valueLabel="복습수" />);
    expect(screen.getByTestId("bar").getAttribute("data-name")).toBe("복습수");
  });

  // [Boundary] colorAccessor 미지정 → Cell 미렌더 (falsy 분기)
  it("[Boundary] colorAccessor 없으면 Cell 미렌더", () => {
    render(<BaseBarChart data={data} />);
    expect(screen.queryByTestId("cell")).toBeNull();
  });

  // [Boundary] 빈 데이터 → Cell 없음, 차트 컨테이너만
  it("[Boundary] 빈 데이터 — Cell 없이 정상 렌더", () => {
    render(<BaseBarChart data={[]} colorAccessor={() => "#000"} />);
    expect(screen.queryByTestId("cell")).toBeNull();
    expect(screen.getByTestId("barchart")).toBeTruthy();
  });

  // [Boundary] height/domain/valueAxisAllowDecimals 커스텀 props 전달
  it("[Boundary] custom height → ResponsiveContainer에 전달", () => {
    render(<BaseBarChart data={data} height={300} valueAxisAllowDecimals />);
    expect(screen.getByTestId("responsive").getAttribute("data-height")).toBe("300");
  });

  // 순수 프레젠테이션 — [Error] 자연 부재 (외부 호출/IO 없음, recharts에 props 위임만).
});
