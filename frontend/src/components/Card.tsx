import React from "react";

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padded?: boolean;
  header?: React.ReactNode;
  footer?: React.ReactNode;
}

export const Card: React.FC<CardProps> = ({
  padded = true,
  header,
  footer,
  children,
  className,
  ...props
}) => {
  return (
    <div className={`card ${className ?? ""}`} {...props}>
      {header && <div className="card-header">{header}</div>}
      <div className={padded ? "card-body" : ""}>{children}</div>
      {footer && <div className="card-footer">{footer}</div>}
    </div>
  );
};

export const CardHeader: React.FC<{ title?: string; sub?: string; actions?: React.ReactNode }> = ({
  title,
  sub,
  actions,
}) => {
  return (
    <div className="card-header" style={{ width: "100%", borderBottom: "0", padding: 0 }}>
      <div>
        {title && <h3 className="panel-title">{title}</h3>}
        {sub && <p className="panel-sub">{sub}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
};
